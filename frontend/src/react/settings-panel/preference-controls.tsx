import { SegmentedControl, SegmentedControlItem } from '@/components/base/segmented-control/segmented-control';
import { Icon } from './icon';
import type { Choice } from './settings-panel-api';

export function PreferenceSegments({ id, label, options, value, iconOnly, onChoose }: {
  id: string; label: string; options: readonly Choice[]; value: string; iconOnly?: boolean; onChoose(value: string): void;
}) {
  return <div id={id} className="peach-react"><SegmentedControl aria-label={label} selectedKeys={[value]}
    onSelectionChange={keys => { const [next] = keys; if (typeof next === 'string') onChoose(next) }}>
    {options.map(([key, name, icon]) => <SegmentedControlItem key={key} id={key} aria-label={name}
      data-preference-choice={key}><span className="inline-flex items-center gap-1.5">
      {icon ? <span className="inline-flex size-4 shrink-0 [&>svg]:size-full" title={iconOnly ? name : undefined}><Icon name={icon} /></span> : null}
      {!iconOnly || !icon ? name : null}
    </span></SegmentedControlItem>)}
  </SegmentedControl></div>;
}
