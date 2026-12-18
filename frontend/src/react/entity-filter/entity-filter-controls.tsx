/* 首页、资料页、JAV 与关注页共用的浮层小控件：交集条、分区开关与换一批键。 */
import { Radio } from 'react-aria-components';
import { FilterIconButton } from '../components/filter-glass';
import { SEGMENTED_GLASS_TRACK, SEGMENT_GLASS } from '../components/segmented';
import { GlassSegmentGroup } from '../components/glass-segments';
import { spriteGlyph } from '../components/sprite-glyph';
import type { EntityComboItem, EntityFilterActions, SegmentOption } from './entity-filter';
import { t } from '../../i18n';

const ShuffleIcon = spriteGlyph('shuffle');

/** 生效的作品筛选。跟浮层分开摆在它上面：它说的是「现在加了哪些」，一颗一颗撤得掉。首页那条
 *  （`catalog-filter`）是同一枚。 */
export function Combo({ items, hidden, actions }: {
  items: EntityComboItem[]; hidden: boolean; actions: Pick<EntityFilterActions, 'toggleTag' | 'clearFilter' | 'clearAll'>;
}) {
  return (
    <div data-entity-combo="" hidden={hidden}>
      {items.length ? (
        <>
          {items.map((item) => (
            <span key={`${item.kind}:${item.key}`} data-combo-chip="">
              {item.label}
              <button type="button" aria-label={t('catalog:entityFilter.removeChip', { label: item.label })}
                onClick={() => (item.kind === 'untag' ? actions.toggleTag(item.key) : actions.clearFilter(item.key))}>
                ✕
              </button>
            </span>
          ))}
          <button type="button" data-combo-clear="" onClick={actions.clearAll}>{t('catalog:entityFilter.clearAll')}</button>
        </>
      ) : null}
    </div>
  );
}

/** 玻璃上的分段开关：卡片版式、图片布局。选中那一格是浮层选中态那块料。关注页与首页浮层用的是
 *  同一枚；`name` 给那一组单选框一个表单名（首页那组叫 `home-layout`／`jav-layout`）。 */
export function Segments({ name, label, value, options, onChange }: {
  name?: string; label: string; value: string; options: readonly SegmentOption[]; onChange(value: string): void;
}) {
  return (
    <GlassSegmentGroup name={name} aria-label={label} orientation="horizontal" value={value} onChange={onChange}
      data-entity-layout="" className={SEGMENTED_GLASS_TRACK}>
      {options.map(([option, text, symbol]) => {
        const Glyph = spriteGlyph(symbol);
        return (
          <Radio key={option} value={option} aria-label={text} data-glass-segment="" className={SEGMENT_GLASS}>
            <span title={text} className="contents"><Glyph className="size-4" /></span>
          </Radio>
        );
      })}
    </GlassSegmentGroup>
  );
}

export function Shuffle({ onPress, busy = false }: { onPress(): void; busy?: boolean }) {
  return (
    <FilterIconButton data-entity-batch="" label={t('catalog:entityFilter.shuffle')} busy={busy} busyStyle="strand" icon={ShuffleIcon} onPress={onPress} />
  );
}
