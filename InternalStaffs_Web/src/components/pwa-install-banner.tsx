"use client";

import { useEffect, useState } from "react";
import { Bell, Download, X } from "lucide-react";
import { useStaffNotifications } from "@/lib/notification-context";

interface BeforeInstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function PwaInstallBanner({
  title = "Cài đặt ứng dụng YoFaSo & bật thông báo",
  subtitle = "Nhận thông báo đơn mới tức thì và thao tác toàn màn hình trên điện thoại",
}: {
  title?: string;
  subtitle?: string;
}) {
  const { webPushState, webPushBusy, enableWebPush } = useStaffNotifications();
  const [deferred, setDeferred] = useState<BeforeInstallEvent | null>(null);
  const [standalone] = useState(() => {
    if (typeof window === "undefined") return true;
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    );
  });
  const [iosGuide, setIosGuide] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  const isIos =
    typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);
  const showInstall = !standalone && (Boolean(deferred) || isIos);
  const showPush = webPushState === "disabled";

  if (dismissed || (!showInstall && !showPush)) return null;

  const handleInstall = async () => {
    if (deferred) {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      if (choice.outcome === "accepted") setDeferred(null);
    } else if (isIos) {
      setIosGuide((v) => !v);
    }
  };

  const handlePush = async () => {
    await enableWebPush();
  };

  return (
    <div className="mb-3 rounded-xl border border-border bg-surface p-3 shadow-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold text-foreground">{title}</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Ẩn thông báo cài đặt"
          className="rounded-md p-1 text-muted-foreground hover:bg-surface-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {showInstall && (
          <button
            type="button"
            onClick={() => void handleInstall()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
          >
            <Download className="h-3.5 w-3.5" />
            Cài đặt ra màn hình chính
          </button>
        )}
        {showPush && (
          <button
            type="button"
            disabled={webPushBusy}
            onClick={() => void handlePush()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-surface-muted px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-accent-subtle disabled:opacity-50"
          >
            <Bell className="h-3.5 w-3.5" />
            {webPushBusy ? "Đang bật thông báo..." : "Bật thông báo đẩy"}
          </button>
        )}
      </div>
      {iosGuide && (
        <p className="mt-2 rounded-lg bg-surface-muted px-2.5 py-2 text-[11px] text-muted-foreground">
          Trên Safari iPhone/iPad: chạm nút <strong>Chia sẻ (Share)</strong> ở thanh dưới cùng rồi chọn{" "}
          <strong>Thêm vào Màn hình chính (Add to Home Screen)</strong>.
        </p>
      )}
    </div>
  );
}
