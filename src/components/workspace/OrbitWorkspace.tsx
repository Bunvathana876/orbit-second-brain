"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useOrbit } from "@/context/OrbitContext";
import { Sidebar } from "@/components/workspace/Sidebar";
import { MapHud } from "@/components/workspace/MapHud";
import { CustomizePanel } from "@/components/workspace/CustomizePanel";
import { NoteDrawer } from "@/components/editor/NoteDrawer";
import { GlobalSearchModal } from "@/components/workspace/GlobalSearchModal";
import { WorkspaceModals } from "@/components/modals/WorkspaceModals";

const ListViewFallback = dynamic(
  () =>
    import("@/components/workspace/ListViewFallback").then(
      (mod) => mod.ListViewFallback
    ),
  { ssr: false }
);

const AgentHandoffModal = dynamic(
  () =>
    import("@/components/modals/AgentHandoffModal").then(
      (mod) => mod.AgentHandoffModal
    ),
  { ssr: false }
);

const PerfMonitor = dynamic(
  () =>
    import("@/components/workspace/PerfMonitor").then(
      (mod) => mod.PerfMonitor
    ),
  { ssr: false }
);

const UniverseCanvas = dynamic(
  () =>
    import("@/components/three/UniverseCanvas").then(
      (mod) => mod.UniverseCanvas
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center bg-orbit-void font-mono text-[12px] text-orbit-muted">
        Initializing cosmic canvas...
      </div>
    ),
  }
);

const AsciiUniverseCanvas = dynamic(
  () =>
    import("@/components/ascii/AsciiUniverseCanvas").then(
      (mod) => mod.AsciiUniverseCanvas
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center bg-[#02040a] font-mono text-[12px] text-orbit-muted">
        Initializing ASCII atlas...
      </div>
    ),
  }
);

export function OrbitWorkspace() {
  const { preferences, selectedNote, webgl, drawerOpen, agentModalOpen } = useOrbit();
  const [narrow, setNarrow] = useState(false);

  useEffect(() => {
    const viewport = window.matchMedia("(max-width: 1023px)");
    const sync = () => setNarrow(viewport.matches);
    sync();
    viewport.addEventListener("change", sync);
    return () => viewport.removeEventListener("change", sync);
  }, []);

  const covered = drawerOpen && (narrow || preferences.fullWidthReader);

  useEffect(() => {
    const modeTitle =
      preferences.mapMode === "black-hole"
        ? "Black Hole"
        : preferences.mapMode === "galaxy"
          ? "Galaxy"
          : "Graph";
    document.title = selectedNote
      ? `${selectedNote.title} · ${modeTitle} | Orbit`
      : `${modeTitle} | Orbit`;
  }, [preferences.mapMode, selectedNote]);

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-orbit-void text-orbit-text">
      {/* Edge-to-Edge Cosmic Workspace + Floating Midnight Controls */}
      <main
        id="orbit-main"
        inert={covered}
        tabIndex={-1}
        className="relative [container-type:inline-size] flex-1 min-w-0 h-full overflow-hidden focus:outline-none"
      >
        <h1 className="visually-hidden">
          Orbit Second Brain — {preferences.mapMode} workspace
        </h1>

        {/* Floating Top Strip, Right Inspector & Bottom Controls */}
        <MapHud />

        {/* Floating Collapsible Left Navigator */}
        <Sidebar inert={covered} />

        {/* Floating View & Graphics Popover */}
        <CustomizePanel />

        {/* Edge-to-Edge Universe (ASCII Canvas 2D or Cinematic WebGL; unmounted in List view) */}
        {!preferences.listViewFallback &&
          (preferences.visualStyle === "ascii" ? (
            <div className="h-full w-full">
              <AsciiUniverseCanvas covered={covered} />
            </div>
          ) : (
            webgl && (
              <div className="h-full w-full">
                <UniverseCanvas covered={covered} />
              </div>
            )
          ))}

        {preferences.listViewFallback && <ListViewFallback />}

        {/* Optional Developer Performance Monitor (zero overhead when disabled) */}
        {preferences.showPerfMonitor && <PerfMonitor />}
      </main>

      {/* Docked / Full-Width Markdown Reader & Editor */}
      <NoteDrawer />

      {/* Native <dialog> Modals */}
      <GlobalSearchModal />
      {agentModalOpen && <AgentHandoffModal />}
      <WorkspaceModals />
    </div>
  );
}
