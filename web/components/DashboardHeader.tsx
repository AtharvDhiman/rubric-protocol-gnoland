import type { ReactNode } from "react";

export function DashboardHeader({
  label,
  title,
  description,
  children,
}: {
  label: ReactNode;
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <header className="dash-header dash-banner">
      <div className="dash-heading">
        <div className="eyebrow">{label}</div>
        <h1>
          {title}
          <em aria-hidden="true">.</em>
        </h1>
        {description && <p>{description}</p>}
      </div>
      {children && <div className="dash-action">{children}</div>}
    </header>
  );
}
