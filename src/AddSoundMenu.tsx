import { useState } from 'react';
import { Button, Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@momo/workbench/react';
import { Plus, X } from 'lucide-react';
import { t } from './i18n';

export type AddSoundAction = 'effects' | 'impact' | 'library' | 'audio' | 'notes' | 'group' | 'project';
export function AddSoundMenu({ onAdd, disabled, groupName }: { onAdd: (action: AddSoundAction) => void; disabled?: boolean; groupName?: string }) {
  const [open, setOpen] = useState(false);
  const inGroup = groupName !== undefined;
  const label = inGroup ? t('add.intoGroup', groupName) : t('add.title');
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger disabled={disabled} aria-label={label} title={inGroup ? label : undefined}
      render={inGroup ? <button type="button" className="icon-button" /> : <Button variant="outline" />}>
      <Plus size={14} aria-hidden="true" />{!inGroup && label}
    </PopoverTrigger>
    <PopoverContent align="start" className="layer-tool-popover">
      <div className="layer-tool-heading"><PopoverTitle>{label}</PopoverTitle><Button variant="ghost" size="icon-sm" aria-label={t('action.close')} onClick={() => setOpen(false)}><X size={14} /></Button></div>
      <div className="layer-selection-settings">{(['effects', 'impact', 'library', 'audio', 'notes', 'group', 'project'] as const).map(action => <Button key={action} variant="outline" title={action === "audio" || action === "project" ? t(`add.${action}Help`) : undefined} onClick={() => { setOpen(false); onAdd(action); }}>{t('add.' + action)}</Button>)}</div>
    </PopoverContent>
  </Popover>;
}
