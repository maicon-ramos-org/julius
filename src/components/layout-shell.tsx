"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Sidebar } from "./sidebar";

// Apresentação apenas: a proteção das páginas continua no middleware.
export function LayoutShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  if (path === "/" || path === "/ofertas/embutido" || path === "/login") return children;

  return <>
    <Sidebar />
    <main className="md:ml-64 p-4 md:p-8 pt-16 md:pt-8">{children}</main>
  </>;
}