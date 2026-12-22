import { type ReactNode } from 'react';

/** Remounts on every navigation between the access screens, so each one enters with `.page-in`. */
export default function AuthTemplate({ children }: { children: ReactNode }) {
  return <div className="page-in">{children}</div>;
}
