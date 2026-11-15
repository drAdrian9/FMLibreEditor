//! A data watchpoint on the running game: which instructions read or write an address, with the registers and the
//! return addresses on the stack at each hit. It attaches to the game as a debugger, sets a hardware breakpoint (the
//! CPU's debug registers, nothing in the game's code changes) on every thread, collects the hits for a while, then
//! takes the breakpoints off and detaches; the game is never killed with the probe (DebugSetProcessKillOnExit).

#![cfg(windows)]

use std::collections::BTreeMap;
use std::mem::zeroed;
use std::time::{Duration, Instant};

use anyhow::{Result, bail};
use fmlibre_mem::{Module, Process};
use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
use windows_sys::Win32::System::Diagnostics::Debug::{
    CONTEXT, CONTEXT_DEBUG_REGISTERS_AMD64, CONTEXT_FULL_AMD64, ContinueDebugEvent, DEBUG_EVENT, DebugActiveProcess,
    DebugActiveProcessStop, DebugSetProcessKillOnExit, GetThreadContext, SetThreadContext, WaitForDebugEvent,
};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, TH32CS_SNAPTHREAD, THREADENTRY32, Thread32First, Thread32Next,
};
use windows_sys::Win32::System::Threading::{
    OpenThread, ResumeThread, SuspendThread, THREAD_GET_CONTEXT, THREAD_SET_CONTEXT, THREAD_SUSPEND_RESUME,
};

const DBG_CONTINUE: i32 = 0x0001_0002;
const DBG_EXCEPTION_NOT_HANDLED: i32 = 0x8001_0001u32 as i32;
const EXCEPTION_SINGLE_STEP: i32 = 0x8000_0004u32 as i32;
const EXCEPTION_BREAKPOINT: i32 = 0x8000_0003u32 as i32;
const EXCEPTION_DEBUG_EVENT: u32 = 1;
const CREATE_THREAD_DEBUG_EVENT: u32 = 2;
const CREATE_PROCESS_DEBUG_EVENT: u32 = 3;
const LOAD_DLL_DEBUG_EVENT: u32 = 6;

/// What the watchpoint catches.
#[derive(Clone, Copy)]
pub enum Access {
    Write,
    ReadWrite,
}

/// A CONTEXT aligned as the API wants it.
#[repr(C, align(16))]
struct Context(CONTEXT);

fn new_context(flags: u32) -> Box<Context> {
    // SAFETY: CONTEXT is plain data; all zeroes is a valid value to fill in.
    let mut context: Box<Context> = Box::new(unsafe { zeroed() });
    context.0.ContextFlags = flags;
    context
}

/// The game's threads.
fn threads(pid: u32) -> Vec<u32> {
    let mut out = Vec::new();
    // SAFETY: plain ToolHelp calls on a snapshot handle we own and close.
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
        if snap.is_null() || snap as isize == -1 {
            return out;
        }
        let mut entry: THREADENTRY32 = zeroed();
        entry.dwSize = size_of::<THREADENTRY32>() as u32;
        if Thread32First(snap, &mut entry) != 0 {
            loop {
                if entry.th32OwnerProcessID == pid {
                    out.push(entry.th32ThreadID);
                }
                if Thread32Next(snap, &mut entry) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snap);
    }
    out
}

/// The debug register bits for `slot` (0-3): enabled locally, on `access`, over `len` bytes.
fn dr7(slot: usize, access: Access, len: u8) -> u64 {
    let rw: u64 = match access {
        Access::Write => 0b01,
        Access::ReadWrite => 0b11,
    };
    let size: u64 = match len {
        1 => 0b00,
        2 => 0b01,
        8 => 0b10,
        _ => 0b11,
    };
    (1 << (2 * slot)) | (rw << (16 + 4 * slot)) | (size << (18 + 4 * slot))
}

/// The DR7 bits our slots use: the local enables (0-7) and the access and size fields (16-31).
const DR7_OURS: u64 = 0xFFFF_00FF;

/// Sets (or, with `None`, clears) the watchpoint on one thread, suspending it while its registers change. A thread
/// that stopped meanwhile is left alone.
fn arm(thread: HANDLE, watch: Option<(&[u64], u64)>, suspend: bool) -> bool {
    // SAFETY: the thread handle has the rights asked for; the context is aligned and sized for the call.
    unsafe {
        if suspend && SuspendThread(thread) == u32::MAX {
            return false;
        }
        let mut context = new_context(CONTEXT_DEBUG_REGISTERS_AMD64);
        let mut ok = GetThreadContext(thread, &mut context.0) != 0;
        if ok {
            match watch {
                Some((addresses, control)) => {
                    let slots = [&mut context.0.Dr0, &mut context.0.Dr1, &mut context.0.Dr2, &mut context.0.Dr3];
                    for (slot, register) in slots.into_iter().enumerate() {
                        *register = addresses.get(slot).copied().unwrap_or(0);
                    }
                    context.0.Dr7 = (context.0.Dr7 & !DR7_OURS) | control;
                }
                None => {
                    context.0.Dr0 = 0;
                    context.0.Dr1 = 0;
                    context.0.Dr2 = 0;
                    context.0.Dr3 = 0;
                    context.0.Dr7 &= !DR7_OURS;
                }
            }
            context.0.Dr6 = 0;
            ok = SetThreadContext(thread, &context.0) != 0;
        }
        if suspend {
            ResumeThread(thread);
        }
        ok
    }
}

fn open_thread(tid: u32) -> HANDLE {
    // SAFETY: a plain OpenThread; a null handle is checked by the callers.
    unsafe { OpenThread(THREAD_GET_CONTEXT | THREAD_SET_CONTEXT | THREAD_SUSPEND_RESUME, 0, tid) }
}

/// One instruction that touched the address: how often, and what one of its hits looked like.
struct Hit {
    count: usize,
    slot: usize,
    registers: [(&'static str, u64); 16],
    stack: Vec<u64>,
}

fn place(modules: &[Module], address: u64) -> String {
    match modules.iter().find(|m| m.contains(address)) {
        Some(m) => format!("{}+{:#x}", m.name, address - m.base),
        None => format!("{address:#x}"),
    }
}

/// Watches each of `addresses` (at most 4, `len` bytes each, aligned to it) for `seconds`, or until `max` hits, and prints each instruction
/// that touched it, after the access (the CPU stops on the instruction after it).
pub fn watch(
    pid: u32,
    process: &Process,
    modules: &[Module],
    addresses: &[u64],
    len: u8,
    access: Access,
    seconds: u64,
    max: usize,
) -> Result<()> {
    if !matches!(len, 1 | 2 | 4 | 8) || addresses.iter().any(|a| a % u64::from(len) != 0) {
        bail!("the length must be 1, 2, 4 or 8 and the addresses aligned to it");
    }
    if addresses.is_empty() || addresses.len() > 4 {
        bail!("watch 1 to 4 addresses (the CPU has four debug registers)");
    }
    let control = (0..addresses.len()).map(|slot| dr7(slot, access, len)).fold(0, |a, b| a | b);
    // SAFETY: attaching as a debugger; from here on the game is never killed when the probe exits.
    unsafe {
        if DebugActiveProcess(pid) == 0 {
            bail!("could not attach to the game as a debugger (run the probe as the same user, or as administrator)");
        }
        DebugSetProcessKillOnExit(0);
    }
    let mut handles: BTreeMap<u32, HANDLE> = BTreeMap::new();
    let mut hits: BTreeMap<u64, Hit> = BTreeMap::new();
    let mut total = 0usize;
    let deadline = Instant::now() + Duration::from_secs(seconds);
    let mut armed = false;
    let shown: Vec<String> = addresses.iter().map(|a| format!("{a:#x}")).collect();
    println!("attached; watching {} ({len} bytes) for {seconds} s: use the game now", shown.join(", "));

    loop {
        let mut event: DEBUG_EVENT = unsafe { zeroed() };
        // SAFETY: waiting on our own debuggee's events.
        let got = unsafe { WaitForDebugEvent(&mut event, 100) } != 0;
        if !got {
            if Instant::now() >= deadline || total >= max {
                break;
            }
            continue;
        }
        let mut status = DBG_CONTINUE;
        match event.dwDebugEventCode {
            CREATE_PROCESS_DEBUG_EVENT => unsafe {
                let file = event.u.CreateProcessInfo.hFile;
                if !file.is_null() {
                    CloseHandle(file);
                }
            },
            LOAD_DLL_DEBUG_EVENT => unsafe {
                let file = event.u.LoadDll.hFile;
                if !file.is_null() {
                    CloseHandle(file);
                }
            },
            CREATE_THREAD_DEBUG_EVENT => {
                let handle = open_thread(event.dwThreadId);
                if !handle.is_null() {
                    // The new thread is stopped with the process: no need to suspend it.
                    if armed {
                        arm(handle, Some((addresses, control)), false);
                    }
                    handles.insert(event.dwThreadId, handle);
                }
            }
            EXCEPTION_DEBUG_EVENT => {
                let code = unsafe { event.u.Exception.ExceptionRecord.ExceptionCode };
                if code == EXCEPTION_BREAKPOINT && !armed {
                    // The attach's own breakpoint: every thread is stopped now, the moment to arm them all.
                    let (mut set, mut all) = (0, 0);
                    for tid in threads(pid) {
                        all += 1;
                        let handle = *handles.entry(tid).or_insert_with(|| open_thread(tid));
                        if !handle.is_null() && arm(handle, Some((addresses, control)), false) {
                            set += 1;
                        }
                    }
                    println!("armed {set} of {all} threads");
                    armed = true;
                } else if code == EXCEPTION_SINGLE_STEP {
                    let handle = *handles.entry(event.dwThreadId).or_insert_with(|| open_thread(event.dwThreadId));
                    let mut context = new_context(CONTEXT_FULL_AMD64 | CONTEXT_DEBUG_REGISTERS_AMD64);
                    if !handle.is_null() && unsafe { GetThreadContext(handle, &mut context.0) } != 0 {
                        let c = &context.0;
                        if c.Dr6 & 0xF != 0 {
                            let slot = c.Dr6.trailing_zeros() as usize;
                            total += 1;
                            let stack: Vec<u64> = process
                                .read_bytes(c.Rsp, 0x800)
                                .map(|bytes| {
                                    bytes
                                        .as_chunks::<8>()
                                        .0
                                        .iter()
                                        .map(|w| u64::from_le_bytes(*w))
                                        .filter(|&w| modules.iter().any(|m| m.contains(w)))
                                        .take(12)
                                        .collect()
                                })
                                .unwrap_or_default();
                            let registers = [
                                ("rax", c.Rax),
                                ("rbx", c.Rbx),
                                ("rcx", c.Rcx),
                                ("rdx", c.Rdx),
                                ("rsi", c.Rsi),
                                ("rdi", c.Rdi),
                                ("rbp", c.Rbp),
                                ("rsp", c.Rsp),
                                ("r8", c.R8),
                                ("r9", c.R9),
                                ("r10", c.R10),
                                ("r11", c.R11),
                                ("r12", c.R12),
                                ("r13", c.R13),
                                ("r14", c.R14),
                                ("r15", c.R15),
                            ];
                            let first = !hits.contains_key(&c.Rip);
                            let stack_text: Vec<String> = stack.iter().map(|&w| place(modules, w)).collect();
                            hits.entry(c.Rip).or_insert(Hit { count: 0, slot, registers, stack }).count += 1;
                            if first {
                                // Said at once, so that a stop before the end loses nothing.
                                println!(
                                    "  hit [{slot}] {} rax={:#x} rcx={:#x} rdx={:#x} r8={:#x} | {}",
                                    place(modules, c.Rip),
                                    c.Rax,
                                    c.Rcx,
                                    c.Rdx,
                                    c.R8,
                                    stack_text.join(" < ")
                                );
                            }
                        }
                        context.0.Dr6 = 0;
                        unsafe { SetThreadContext(handle, &context.0) };
                    }
                } else if code != EXCEPTION_BREAKPOINT {
                    // The game's own exceptions are its own to handle.
                    status = DBG_EXCEPTION_NOT_HANDLED;
                }
            }
            _ => {}
        }
        // SAFETY: continuing the event just received.
        unsafe { ContinueDebugEvent(event.dwProcessId, event.dwThreadId, status) };
        if Instant::now() >= deadline || total >= max {
            break;
        }
    }

    // Off every thread, then any event still pending answered, then detach.
    for tid in threads(pid) {
        let handle = *handles.entry(tid).or_insert_with(|| open_thread(tid));
        if !handle.is_null() {
            arm(handle, None, true);
        }
    }
    // At most a few seconds: a game that keeps raising its own exceptions would keep this loop going.
    let drain_until = Instant::now() + Duration::from_secs(3);
    while Instant::now() < drain_until {
        let mut event: DEBUG_EVENT = unsafe { zeroed() };
        if unsafe { WaitForDebugEvent(&mut event, 50) } == 0 {
            break;
        }
        // A thread still stopping on the watchpoint has it taken off now.
        if event.dwDebugEventCode == EXCEPTION_DEBUG_EVENT
            && unsafe { event.u.Exception.ExceptionRecord.ExceptionCode } == EXCEPTION_SINGLE_STEP
        {
            let handle = *handles.entry(event.dwThreadId).or_insert_with(|| open_thread(event.dwThreadId));
            if !handle.is_null() {
                arm(handle, None, false);
            }
        }
        let status = if event.dwDebugEventCode == EXCEPTION_DEBUG_EVENT
            && unsafe { event.u.Exception.ExceptionRecord.ExceptionCode } != EXCEPTION_SINGLE_STEP
            && unsafe { event.u.Exception.ExceptionRecord.ExceptionCode } != EXCEPTION_BREAKPOINT
        {
            DBG_EXCEPTION_NOT_HANDLED
        } else {
            DBG_CONTINUE
        };
        unsafe { ContinueDebugEvent(event.dwProcessId, event.dwThreadId, status) };
    }
    let stopped = unsafe { DebugActiveProcessStop(pid) } != 0;
    println!(
        "{}",
        if stopped { "detach requested" } else { "detach failed: the game stays attached until the probe exits" }
    );
    for handle in handles.into_values() {
        if !handle.is_null() {
            unsafe { CloseHandle(handle) };
        }
    }
    println!("detached; {total} hit(s) at {} instruction(s)", hits.len());
    for (rip, hit) in &hits {
        println!("\n  [{}] {} x{}", hit.slot, place(modules, *rip), hit.count);
        let regs: Vec<String> = hit.registers.iter().map(|(name, value)| format!("{name}={value:#x}")).collect();
        println!("    {}", regs.join(" "));
        let stack: Vec<String> = hit.stack.iter().map(|&w| place(modules, w)).collect();
        println!("    stack: {}", stack.join(" < "));
    }
    Ok(())
}
