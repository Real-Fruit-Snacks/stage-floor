type ActionLabelProps =
  | { labels: [string, string]; current: boolean }
  | { labels: [string, string, string]; current: 0 | 1 | 2 };

/** Reserve each action's alternatives at the current font and wrap width. */
export function ActionLabel({ labels, current }: ActionLabelProps) {
  return (
    <span className="rfs-label-slot">
      <span>{labels[Number(current)]}</span>
      {labels.map(label => <span key={label} aria-hidden="true" data-measure={label} />)}
    </span>
  );
}
