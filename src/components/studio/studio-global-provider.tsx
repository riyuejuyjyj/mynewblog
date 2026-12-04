"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { useStudioAuth } from "@/components/studio/hooks/use-studio-auth";
import { useStudioMusicActions } from "@/components/studio/hooks/use-studio-music-actions";
import { useStudioUpload } from "@/components/studio/hooks/use-studio-upload";
import { MusicBoard } from "@/components/studio/music-board";
import type { StudioView, UploadFolder } from "@/components/studio/types";
import {
  GLOBAL_MUSIC_COMMAND_EVENT,
  type GlobalMusicCommandDetail,
} from "@/lib/global-ui-events";

type StudioGlobalContextValue = {
  activeView: StudioView;
  auth: ReturnType<typeof useStudioAuth>;
  operations: string[];
  pushOperation: (entry: string) => void;
  setActiveView: (view: StudioView) => void;
  setMusicStageElement: (element: HTMLDivElement | null) => void;
  uploadFile: (file: File, folder: UploadFolder) => Promise<string | null>;
  uploadStatus: string;
};

const StudioGlobalContext = createContext<StudioGlobalContextValue | null>(
  null,
);

export function StudioGlobalProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isOnStudio = pathname?.startsWith("/studio") ?? false;
  const auth = useStudioAuth(isOnStudio);

  const [activeView, setActiveView] = useState<StudioView>("dashboard");
  const [musicStageElement, setMusicStageElement] =
    useState<HTMLDivElement | null>(null);
  const [operations, setOperations] = useState<string[]>([
    "创作室已就绪",
    "评论审核与 R2 媒体已接入",
  ]);

  const pushOperation = useCallback((entry: string) => {
    setOperations((current) => [entry, ...current].slice(0, 6));
  }, []);

  const { uploadFile, uploadStatus } = useStudioUpload(pushOperation);

  const music = useStudioMusicActions({
    activeView: isOnStudio ? activeView : "dashboard",
    enabled: auth.isAuthenticated,
    onOperation: pushOperation,
  });

  const openStudioMusicLibrary = useCallback(() => {
    setActiveView("music");
    router.push("/studio");
  }, [router]);

  useEffect(() => {
    if (!auth.isAuthenticated) return;

    function handleMusicCommand(event: Event) {
      const action = (event as CustomEvent<GlobalMusicCommandDetail>).detail
        ?.action;
      if (action === "open-library") {
        openStudioMusicLibrary();
      }
    }

    window.addEventListener(GLOBAL_MUSIC_COMMAND_EVENT, handleMusicCommand);
    return () => {
      window.removeEventListener(
        GLOBAL_MUSIC_COMMAND_EVENT,
        handleMusicCommand,
      );
    };
  }, [auth.isAuthenticated, openStudioMusicLibrary]);

  const contextValue = useMemo<StudioGlobalContextValue>(
    () => ({
      activeView,
      auth,
      operations,
      pushOperation,
      setActiveView,
      setMusicStageElement,
      uploadFile,
      uploadStatus,
    }),
    [
      activeView,
      auth,
      operations,
      pushOperation,
      uploadFile,
      uploadStatus,
    ],
  );

  const showFullMusicBoard =
    isOnStudio && activeView === "music" && Boolean(musicStageElement);

  return (
    <StudioGlobalContext.Provider value={contextValue}>
      {children}
      {auth.isAuthenticated ? (
        <MusicBoard
          {...music}
          mode={showFullMusicBoard ? "full" : "background"}
          portalTarget={musicStageElement}
          uploadStatus={uploadStatus}
          onOpenMusicLibrary={!isOnStudio ? openStudioMusicLibrary : undefined}
          onUploadAudio={uploadFile}
        />
      ) : null}
    </StudioGlobalContext.Provider>
  );
}

export function useStudioGlobal() {
  const context = useContext(StudioGlobalContext);
  if (!context) {
    throw new Error("useStudioGlobal must be used within StudioGlobalProvider");
  }
  return context;
}
