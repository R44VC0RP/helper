interface BadgeProps {
  type: string;
  label?: string;
}

export default function Badge({ type, label }: BadgeProps) {
  const text = label || type;
  const className = `badge badge-${type.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;
  return <span className={className}>{text}</span>;
}
