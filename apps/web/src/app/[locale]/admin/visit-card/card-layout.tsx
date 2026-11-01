"use client";

import { cn } from "cn";
import { useState, type ReactNode } from "react";

type Panel = "talk" | "prepare" | "demo";

/**
 * Phones get three tabs, so the founder sees one job at a time in the field. Wide screens
 * show the talk track on the left (it stays in view) and preparation and demo on the right.
 */
export function CardLayout({
  labels,
  talk,
  prepare,
  demo,
}: {
  labels: Record<Panel, string>;
  talk: ReactNode;
  prepare: ReactNode;
  demo: ReactNode;
}) {
  const [active, setActive] = useState<Panel>("talk");
  const shown = (panel: Panel) => (active === panel ? "grid" : "hidden");

  return (
    <div className="grid gap-4">
      <div
        role="tablist"
        className="sticky top-0 z-10 -mx-1 grid grid-cols-3 gap-1 rounded-xl bg-muted p-1 text-sm lg:hidden"
      >
        {(Object.keys(labels) as Panel[]).map((panel) => (
          <button
            key={panel}
            type="button"
            role="tab"
            aria-selected={active === panel}
            onClick={() => setActive(panel)}
            className={cn(
              "rounded-lg px-2 py-2 font-medium text-muted-foreground",
              active === panel && "bg-background text-foreground shadow-sm",
            )}
          >
            {labels[panel]}
          </button>
        ))}
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div
          role="tabpanel"
          className={cn(
            shown("talk"),
            "content-start gap-5 lg:sticky lg:top-4 lg:row-span-2 lg:grid lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto",
          )}
        >
          {talk}
        </div>
        <div role="tabpanel" className={cn(shown("prepare"), "content-start gap-5 lg:grid")}>
          {prepare}
        </div>
        <div role="tabpanel" className={cn(shown("demo"), "content-start gap-5 lg:grid")}>
          {demo}
        </div>
      </div>
    </div>
  );
}
