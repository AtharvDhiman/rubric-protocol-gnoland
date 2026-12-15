import type { ReactNode } from "react";
import styles from "./DashboardHeader.module.css";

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
    <header className={`dash-header dash-banner ${styles.masthead}`}>
      <div className={styles.heading}>
        <div className={`eyebrow ${styles.label}`}>{label}</div>
        <h1>
          {title}
          <em aria-hidden="true">.</em>
        </h1>
        {description && <p>{description}</p>}
      </div>
      {children && <div className={styles.action}>{children}</div>}
    </header>
  );
}
