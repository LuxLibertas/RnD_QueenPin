import { addRepositoryEvidenceAction, archiveEvidenceAction, linkEvidenceAction, updateEvidenceAction } from "@/app/risks-decisions/actions";
import { ArchivePanel } from "@/app/_panels/shared-panels";
import type { EvidenceRecord } from "@/server/queries/evidence";
import { DateField, Hidden, SelectField, TextArea, TextField, type SelectOption } from "@/ui/forms/Fields";
import { EVIDENCE_KIND_OPTIONS } from "@/ui/forms/options";
import { SidePanel } from "@/ui/forms/SidePanel";

const LOCATION_HINT = "A web address becomes a link. A file location, such as S:\\lab\\run4.xlsx, is kept as text to copy.";
const GATE_HINT = "Linking to a gate locks its acceptance criteria, because evidence collection has begun.";

function EvidenceFields({ evidence, today }: { evidence?: EvidenceRecord; today: string }) {
  return (
    <>
      <TextField label="Title" name="title" required defaultValue={evidence?.title} />
      <SelectField label="Kind" name="kind" required options={EVIDENCE_KIND_OPTIONS} defaultValue={evidence?.kind ?? "summary"} />
      <TextField label="Link or file location" name="uri" hint={LOCATION_HINT} defaultValue={evidence?.uri} />
      <TextArea label="Summary" name="summary" hint="What this shows, in a sentence or two." defaultValue={evidence?.summary} />
      <DateField label="Recorded on" name="recordedOn" required defaultValue={evidence?.recordedOn ?? today} />
    </>
  );
}

export function NewEvidencePanel({ targets, today }: { targets: readonly SelectOption[]; today: string }) {
  return (
    <SidePanel label="Add evidence" variant="primary" title="Add evidence" action={addRepositoryEvidenceAction} submitLabel="Add evidence">
      <SelectField label="What it supports" name="target" required options={targets} hint={GATE_HINT} />
      <EvidenceFields today={today} />
    </SidePanel>
  );
}

export function EditEvidencePanel({ evidence, today }: { evidence: EvidenceRecord; today: string }) {
  return (
    <SidePanel revision={evidence.revision} label="Edit" ariaLabel={`Edit ${evidence.title}`} variant="quiet" title="Correct this evidence" description="For correcting the record. New findings belong in a new record, so this one stays what was known then." action={updateEvidenceAction} submitLabel="Save">
      <Hidden name="id" value={evidence.id} />
      <EvidenceFields evidence={evidence} today={today} />
    </SidePanel>
  );
}

export function LinkEvidencePanel({ evidence, targets }: { evidence: EvidenceRecord; targets: readonly SelectOption[] }) {
  return (
    <SidePanel label="Link" ariaLabel={`Link ${evidence.title} to something else`} variant="quiet" title="Link to something else" description="A link can't be removed, because a gate decision may rest on it. To retire evidence, archive it." action={linkEvidenceAction} submitLabel="Link">
      <Hidden name="id" value={evidence.id} />
      <SelectField label="What it also supports" name="target" required options={targets} hint={GATE_HINT} />
    </SidePanel>
  );
}

export function ArchiveEvidencePanel({ id }: { id: string }) {
  return <ArchivePanel noun="evidence" id={id} action={archiveEvidenceAction} variant="quiet" />;
}
