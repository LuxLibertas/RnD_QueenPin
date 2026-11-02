import { addEvidenceAction } from "@/app/gates/actions";
import { DateField, Hidden, SelectField, TextArea, TextField } from "@/ui/forms/Fields";
import { EVIDENCE_KIND_OPTIONS } from "@/ui/forms/options";
import { SidePanel, type FormAction } from "@/ui/forms/SidePanel";

export function AddEvidencePanel({
  targetKind,
  targetId,
  today,
  note,
  variant,
}: {
  targetKind: "workItemId" | "milestoneId" | "gateId" | "hypothesisId";
  targetId: string;
  today: string;
  note?: string;
  variant?: "secondary" | "quiet";
}) {
  return (
    <SidePanel label="Add evidence" variant={variant} title="Add evidence" description={note} action={addEvidenceAction} submitLabel="Add evidence">
      <Hidden name="targetKind" value={targetKind} />
      <Hidden name="targetId" value={targetId} />
      <TextField label="Title" name="title" required />
      <SelectField label="Kind" name="kind" required options={EVIDENCE_KIND_OPTIONS} defaultValue="summary" />
      <TextField label="Link or file location" name="uri" />
      <TextArea label="Summary" name="summary" hint="What this shows, in a sentence or two." />
      <DateField label="Recorded on" name="recordedOn" required defaultValue={today} />
    </SidePanel>
  );
}

export function ArchivePanel({ noun, id, action, variant = "danger" }: { noun: string; id: string; action: FormAction; variant?: "danger" | "quiet" }) {
  return (
    <SidePanel
      label="Archive"
      variant={variant}
      title={`Archive this ${noun}`}
      description="Archiving hides it from active views. Nothing is deleted, its history stays reachable, and you can bring it back at any time."
      action={action}
      submitLabel="Archive"
    >
      <Hidden name="id" value={id} />
      <TextArea label="Why" name="reason" required />
    </SidePanel>
  );
}
