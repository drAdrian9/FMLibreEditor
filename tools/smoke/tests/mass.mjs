// A mass edit over one club's players: planned, applied, read back, and undone as one batch. Then one over the club's
// whole staff, as its Staff tab makes it (#311), and that tab's Mass edit button, whose dialog is left without applying.
import { SHOWN, VIS } from "../lib/app.mjs";
import { topClubs } from "../lib/witness.mjs";

export const name = "mass";
export const writes = true;

export async function run({ app, report, probe }) {
  const [, , club] = await topClubs(app, 3);
  const page = await app.must("search_players", { query: "", limit: 3, filter: { clubUid: club.uid } });
  const sample = page.rows;
  const before = sample.map((player) => probe.get("player", player.uid, ["attribute.crossing"])["attribute.crossing"]);
  const preview = await app.must("plan_mass_edit", {
    entity: "player",
    query: "",
    filters: { playerFilter: { clubUid: club.uid } },
    operations: [{ field: "attribute.crossing", operation: { op: "add", amount: 3 } }],
  });
  report.check(`plans +3 crossing for ${club.name}'s players`, preview.targets === page.total && preview.changes > 0,
    `${preview.targets} players, ${preview.changes} changes, ${preview.unchanged} unchanged`);
  const applied = await app.must("apply_mass_edit", { id: preview.id });
  report.check("applies it", applied.applied === preview.changes && applied.failed.length === 0, JSON.stringify(applied.failed.slice(0, 3)));
  const after = sample.map((player) => probe.get("player", player.uid, ["attribute.crossing"])["attribute.crossing"]);
  report.check("the probe reads the new values", after.every((value, i) => value === Math.min(100, before[i] + 3)),
    `${before.join(", ")} → ${after.join(", ")}`);
  const undone = await app.must("undo_batch", { batch: applied.batch });
  report.check("undoes the batch", undone.undone === applied.applied && undone.failed.length === 0, JSON.stringify(undone.failed.slice(0, 3)));
  const back = sample.map((player) => probe.get("player", player.uid, ["attribute.crossing"])["attribute.crossing"]);
  report.check("the probe reads the old values again", back.every((value, i) => value === before[i]), back.join(", "));

  await clubStaff(app, report, probe, club);
}

/**
 * A mass edit of the club's whole staff, by its UID as the Staff tab sends it: planned for exactly the staff the tab
 * lists, applied, read back and undone. Then the tab's Mass edit: its dialog names the club and how many it takes, and
 * a preview there takes the same staff; it is closed without applying, which writes nothing.
 */
async function clubStaff(app, report, probe, club) {
  const FIELD = "attribute.tactical";
  const rows = await app.must("club_staff", { club: club.uid });
  const sample = rows.slice(0, 3);
  const read = () => sample.map((member) => probe.get("staff", member.uid, [FIELD])[FIELD]);
  const before = read();
  const preview = await app.must("plan_mass_edit", {
    entity: "staff",
    query: "",
    filters: { staffFilter: { clubUid: club.uid } },
    operations: [{ field: FIELD, operation: { op: "add", amount: 5 } }],
  });
  report.check(`plans +5 tactical for ${club.name}'s whole staff, as its Staff tab lists them`,
    rows.length > 0 && preview.targets === rows.length && preview.changes > 0,
    `${preview.targets} staff planned, ${rows.length} in the tab, ${preview.changes} changes`);
  const applied = await app.must("apply_mass_edit", { id: preview.id });
  report.check("applies it", applied.applied === preview.changes && applied.failed.length === 0, JSON.stringify(applied.failed.slice(0, 3)));
  const after = read();
  report.check("the probe reads the new values", after.every((value, i) => value === Math.min(100, before[i] + 5)),
    `${before.join(", ")} → ${after.join(", ")}`);
  const undone = await app.must("undo_batch", { batch: applied.batch });
  report.check("undoes the batch", undone.undone === applied.applied && undone.failed.length === 0, JSON.stringify(undone.failed.slice(0, 3)));
  const back = read();
  report.check("the probe reads the old values again", back.every((value, i) => value === before[i]), back.join(", "));

  // Through the tab.
  const logged = (await app.must("change_log")).length;
  await app.openClub(club.name, club.uid);
  const tab = `[...document.querySelectorAll(".profile-tabs [role=tab]")].filter(${SHOWN}).find((t) => t.textContent.trim() === "Staff")`;
  await app.click(tab, "the Staff tab");
  const staffTab = `${VIS}(".club-staff-tab")`;
  await app.waitFor(`${staffTab}?.querySelector("table.club-staff-grid tbody tr")`, "the club's staff", 30000);
  const button = `[...${staffTab}.querySelectorAll(".squad-buttons button")].find((b) => b.textContent === "Mass edit")`;
  await app.click(button, "Mass edit");
  const dialog = `document.querySelector(".mass-dialog")`;
  await app.waitFor(`${dialog}?.querySelector(".mass-field")`, "the mass-edit dialog");
  const scope = await app.js(`${dialog}.querySelector(".mass-scope").textContent`);
  report.check("the tab's Mass edit opens the dialog for the club's whole staff",
    scope.includes(club.name) && scope.includes(String(rows.length)), scope);
  await app.setInput(`${dialog}.querySelector(".mass-field")`, FIELD);
  await app.setInput(`${dialog}.querySelector(".mass-op")`, "add");
  await app.setInput(`${dialog}.querySelector(".mass-value")`, 1);
  await app.click(`${dialog}.querySelector(".mass-preview")`, "Preview");
  await app.waitFor(`${dialog}.querySelector(".mass-summary").textContent !== ""`, "the preview", 30000);
  const summary = await app.js(`${dialog}.querySelector(".mass-summary").textContent`);
  report.check("its preview takes the same staff", summary.includes(`of ${rows.length} staff`), summary);
  await app.shot("mass-club-staff");
  await app.click(`${dialog}.querySelector(".mass-close")`, "Close");
  await app.waitFor(`!${dialog}`, "the dialog to close");
  const focused = await app.js(`document.activeElement?.textContent ?? ""`);
  report.check("closed without applying: nothing written, the focus back on Mass edit",
    (await app.must("change_log")).length === logged && focused === "Mass edit", `focus on "${focused}"`);
  if (await app.js(`!!${VIS}(".profile:not(.popup)")`)) {
    await app.press("Escape");
  }
}
