import { addDependencyAction } from "@/app/timeline/actions";
import { DEPENDENCY_TYPES } from "@/domain/vocabulary";
import { Hidden, SelectField, TextField } from "@/ui/forms/Fields";
import { SidePanel } from "@/ui/forms/SidePanel";
import { DEPENDENCY_TYPE_LABELS } from "@/ui/labels";

export function AddDependencyPanel({ self, targets }: { self: string; targets: readonly { value: string; label: string }[] }) {
  return (
    <SidePanel label="Add a dependency" variant="quiet" title="Add a dependency" description="A dependency warns when late work could push what waits on it. It never moves a date for you." action={addDependencyAction} submitLabel="Add">
      <Hidden name="self" value={self} />
      <SelectField
        label="Direction"
        name="direction"
        required
        defaultValue="waits_on"
        options={[
          { value: "waits_on", label: "This waits on the item below" },
          { value: "holds_up", label: "The item below waits on this" },
        ]}
      />
      <SelectField label="Item" name="other" required options={targets.filter((target) => target.value !== self)} />
      <SelectField label="Waits" name="type" required defaultValue="requires_completion" options={DEPENDENCY_TYPES.map((value) => ({ value, label: DEPENDENCY_TYPE_LABELS[value] }))} />
      <TextField label="Note" name="note" />
    </SidePanel>
  );
}
