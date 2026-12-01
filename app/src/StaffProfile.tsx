import { Fragment, useContext, useEffect, useId, useState, type ReactNode } from "react";
import { AttributeActions } from "./AttributeActions";
import { createPortal } from "react-dom";
import { EditableValue } from "./EditControls";
import { changeStaffJob, offeredStaffJobs } from "./editing";
import { describeError } from "./format";
import { editText, fieldLabel, jobLabel, profileText, STAFF_ATTRIBUTE_LABELS, type StaffAttributeKey } from "./labels";
import { MoveButton } from "./MoveDialog";
import { StaffReleaseButton } from "./StaffReleaseDialog";
import { RenameButton } from "./NamesDialog";
import { ClubLogo, NationFlag, PersonFace, PICTURE_SIZE, WithPicture } from "./Picture";
import {
  attributeRow,
  Born,
  ContractDates,
  Fact,
  personalityRows,
  ProfileFrame,
  RatingGroup,
  ReputationBars,
  useProfileDetails,
  WageFact,
  type RatingRow,
} from "./ProfileParts";
import type { StaffContract, StaffDetails, StaffSummary } from "./types";
import { EditorContext, useProfileEditing } from "./useProfileEditing";

// Attributes in the order FM lists them, by group.
const COACHING: StaffAttributeKey[] = [
  "attacking", "defending", "fitness", "goalkeeping", "possession", "set_pieces", "tactical", "technical",
  "working_with_youngsters",
];
const MENTAL: StaffAttributeKey[] = ["authority", "determination", "motivating", "people_management"];
const KNOWLEDGE: StaffAttributeKey[] = [
  "data_analysis", "judging_ability", "judging_potential", "judging_staff", "negotiating", "tactical_knowledge",
];
const MEDICAL: StaffAttributeKey[] = ["physiotherapy", "sports_science"];

/** The game stores these two as shown (1–20); every other attribute is stored as 0–100. */
const STORED_AS_SHOWN = new Set<string>(["working_with_youngsters", "authority"]);

/** The "You" badge of the manager the user controls. */
export function HumanBadge() {
  return (
    <span className="tag you" title={profileText.youTitle}>
      {profileText.you}
    </span>
  );
}

/**
 * Where a member of staff works: the club, "Unemployed" when they have no job at all, and nothing
 * when they have a job at a team whose club is unknown.
 */
export function employerOf(member: StaffSummary): ReactNode {
  if (member.club !== null) {
    return member.club;
  }
  return member.job === null ? <span className="muted">{profileText.unemployed}</span> : null;
}

/** `employerOf` for a line of text: the club comes with its logo. */
function employerLine(member: StaffSummary): ReactNode {
  if (member.club === null) {
    return employerOf(member);
  }
  return (
    <WithPicture inline picture={<ClubLogo uid={member.clubUid} name={member.club} size={PICTURE_SIZE.textLogo} />}>
      {member.club}
    </WithPicture>
  );
}

/** The parts that are there, with a dot between them. */
function dotted(parts: ReactNode[]): ReactNode {
  return parts
    .filter((part) => part !== null && part !== undefined && part !== false && part !== "")
    .map((part, index) => (
      <Fragment key={index}>
        {index > 0 && " · "}
        {part}
      </Fragment>
    ));
}

interface StaffProfileProps {
  /** The row that was picked; its fields fill the header while the full profile loads. */
  member: StaffSummary;
  /** Changes when the game data is read again, so the profile is too. */
  version: number;
  onClose: () => void;
  /** A dialog over the window instead of a panel beside the staff list (see `StaffDialog`). */
  modal?: boolean;
}

/** The profile of a member of staff named in the advice, as a dialog over the window, like `PlayerDialog`. */
export function StaffDialog({ member, version, onClose }: Omit<StaffProfileProps, "modal">) {
  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          event.preventDefault();
        }
      }}
    >
      <StaffProfile key={member.uid} member={member} version={version} onClose={onClose} modal />
    </div>,
    document.body,
  );
}

/** The profile of one member of staff. Mount it with `key={uid}` so a new person starts at the top. */
export function StaffProfile({ member, version, onClose, modal }: StaffProfileProps) {
  const loaded = useProfileDetails<StaffDetails>("staff_details", member.uid, version);
  const editing = useProfileEditing("staff", member.uid);
  const details = loaded?.details;
  const info: StaffSummary = details ?? member;
  const vitals = [info.dateOfBirth && <Born dateOfBirth={info.dateOfBirth} age={info.age} />, `${profileText.id} ${info.uid}`];

  return (
    <ProfileFrame
      picture={<PersonFace uid={info.uid} name={info.name} size={PICTURE_SIZE.face} />}
      name={info.name}
      fullName={info.fullName}
      badge={info.isHuman ? <HumanBadge /> : undefined}
      meta={dotted([
        info.job !== null && jobLabel(info.job),
        employerLine(info),
        // An input where it is shown while the member of staff is edited, like the abilities.
        info.nation && (
          <EditableValue field="nation">
            <WithPicture inline picture={<NationFlag uid={info.nationUid} />}>
              {info.nation}
            </WithPicture>
          </EditableValue>
        ),
      ])}
      vitals={vitals}
      currentAbility={info.currentAbility}
      potentialAbility={info.potentialAbility}
      modal={modal}
      loaded={loaded}
      onClose={onClose}
      editing={editing}
      actions={
        // Only while the profile is read, not edited. Someone who is not you is signed (with no club) or moved, and
        // released (with a club); anyone, you too, is renamed.
        editing.editable &&
        editing.stage === "view" && (
          <div className="move-actions">
            {!info.isHuman && (
              <MoveButton
                kind="staff"
                player={{ uid: info.uid, name: info.name, club: info.club, clubUid: info.clubUid, job: info.job }}
                contract={null}
                ready={details !== undefined}
              />
            )}
            {!info.isHuman && info.club !== null && info.job !== null && (
              <StaffRelease
                job={info.job}
                member={{ uid: info.uid, name: info.name, club: info.club, clubUid: info.clubUid }}
              />
            )}
            <RenameButton person={{ uid: info.uid, name: info.name }} kind="staff" />
          </div>
        )
      }
    >
      {details && <StaffBody details={details} canChangeJob={editing.stage === "view" && !info.isHuman} />}
    </ProfileFrame>
  );
}

interface StaffReleaseProps {
  /** The member of staff's job, as a contract code. */
  job: number;
  member: { uid: number; name: string; club: string; clubUid: number | null };
}

/**
 * Release, beside Transfer, for a member of staff whose job the editor gives and takes away: not the board, nor a job
 * it cannot name, whom the game keeps in another way. The dialog says why another cannot be released.
 */
function StaffRelease({ job, member }: StaffReleaseProps) {
  const [jobs, setJobs] = useState<number[] | null>(null);

  useEffect(() => {
    let alive = true;
    offeredStaffJobs().then(
      (codes) => alive && setJobs(codes),
      () => alive && setJobs([]),
    );
    return () => {
      alive = false;
    };
  }, []);

  // Our release: Terminate contract (pays what is left) or Mutual termination (an agreed amount).
  return jobs?.includes(job) ? <StaffReleaseButton member={member} /> : null;
}

function StaffBody({ details, canChangeJob }: { details: StaffDetails; canChangeJob: boolean }) {
  return (
    <>
      <AttributeActions entity="staff" details={details} />

      <div className="profile-pair">
        <div className="profile-columns">
          <RatingGroup title={profileText.coaching} rows={attributeRows(details, COACHING)} />
          <div className="profile-stack">
            <RatingGroup title={profileText.mental} rows={attributeRows(details, MENTAL)} />
            <RatingGroup title={profileText.medical} rows={attributeRows(details, MEDICAL)} />
          </div>
          <RatingGroup title={profileText.knowledge} rows={attributeRows(details, KNOWLEDGE)} />
        </div>

        <div className="profile-split">
          <RatingGroup title={profileText.personality} rows={personalityRows(details.personality)} />
          <div className="profile-stack">
            {details.contract && (
              <ContractGroup
                uid={details.uid}
                contract={details.contract}
                canChangeJob={canChangeJob}
                unsackable={details.unsackable}
              />
            )}
            <section className="profile-group">
              <h3>{profileText.reputation}</h3>
              <ReputationBars reputation={details.reputation} />
            </section>
          </div>
        </div>
      </div>
    </>
  );
}

function attributeRows(details: StaffDetails, keys: StaffAttributeKey[]): RatingRow[] {
  return keys.map((key) =>
    attributeRow(key, STAFF_ATTRIBUTE_LABELS[key], details.attributes[key], {
      scale: STORED_AS_SHOWN.has(key) ? 20 : 100,
    }),
  );
}

interface ContractGroupProps {
  uid: number;
  contract: StaffContract;
  /** Whether the job may be changed now: the profile is read, not edited, and it is not yours. */
  canChangeJob: boolean;
  /** Your manager's No Sacking, which the board never sacks him with; null for anyone else. */
  unsackable: boolean | null;
}

function ContractGroup({ uid, contract, canChangeJob, unsackable }: ContractGroupProps) {
  return (
    <section className="profile-group">
      <h3>{profileText.contract}</h3>
      <dl className="stats">
        <Fact label={profileText.job}>{jobLabel(contract.job)}</Fact>
        {unsackable !== null && (
          <Fact label={fieldLabel("staff", "unsackable")} title={profileText.unsackableTitle}>
            <EditableValue field="unsackable" inFact>
              {unsackable ? editText.yes : editText.no}
            </EditableValue>
          </Fact>
        )}
      </dl>
      {canChangeJob && <JobChange uid={uid} job={contract.job} />}
      <WageFact wage={contract.wage} />
      <ContractDates entity="staff" uid={uid} contract={contract} />
    </section>
  );
}

/**
 * Giving the member of staff another job at their club: a button, then a select of the jobs the editor gives and
 * Apply. Offered while the game can be written to, for a job the editor can take away; the game moves them between
 * the club's departments as the job needs, and the change log can undo it.
 */
function JobChange({ uid, job }: { uid: number; job: number }) {
  const { editable, onEdited } = useContext(EditorContext);
  const selectId = useId();
  const [jobs, setJobs] = useState<number[] | null>(null);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(job);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    offeredStaffJobs().then(
      (codes) => alive && setJobs(codes),
      () => alive && setJobs([]),
    );
    return () => {
      alive = false;
    };
  }, []);

  if (!editable || jobs === null || !jobs.includes(job)) {
    return null;
  }
  if (!open) {
    return (
      <button
        type="button"
        className="job-change"
        data-tip={profileText.changeJobTitle}
        onClick={() => {
          setPicked(job);
          setError(null);
          setOpen(true);
        }}
      >
        {profileText.changeJob}
      </button>
    );
  }
  const byName = [...jobs].sort((a, b) => jobLabel(a).localeCompare(jobLabel(b)));
  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      await changeStaffJob(uid, picked);
      setOpen(false);
      // The game has changed: the lists, the profile and the change log read it again.
      onEdited();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="job-change-form">
      <label htmlFor={selectId}>{profileText.newJob}</label>
      <select id={selectId} value={picked} disabled={busy} onChange={(e) => setPicked(Number(e.currentTarget.value))}>
        {byName.map((code) => (
          <option key={code} value={code}>
            {jobLabel(code)}
          </option>
        ))}
      </select>
      <button type="button" className="primary" disabled={busy || picked === job} onClick={() => void apply()}>
        {profileText.applyJob}
      </button>
      <button type="button" disabled={busy} onClick={() => setOpen(false)}>
        {profileText.cancelJob}
      </button>
      {error && (
        <p className="note error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
