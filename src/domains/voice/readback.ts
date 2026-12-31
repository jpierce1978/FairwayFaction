import type { CommandPreview, PreviewLine } from './preview';

/** The preview as a listener needs it: each hole named once, then what is new and what it replaces. */
export function readback({ lines, problems, notes, canSave }: CommandPreview): string {
  let hole = '';
  const said = lines.map(({ title, detail, was }: PreviewLine) => {
    const at = detail.match(/^(Hole \d+): (.*)$/);
    const place = at && at[1] !== hole ? `${at[1]}. ` : '';
    if (at) hole = at[1]!;
    const what = (at ? at[2]! : detail)
      .replace(/ \(([^)]*)\)/g, ', $1')
      .replace(/\+(?=\d)/g, 'plus ')
      .replace(/-(?=\d)/g, 'minus ');
    return `${place}${title}, ${what}${was ? `, ${was}` : ''}.`;
  });
  return [...said, ...problems, ...notes, ...(canSave ? ['Tap Save to keep it.'] : [])].join(' ');
}
