"use client";

import { useEffect, useId, useRef, useState } from "react";
import JsBarcode from "jsbarcode";
import { Camera, ImageUp, RefreshCw, ScanLine, X } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Trích xuất mã đơn hàng chuẩn (VD: DH00000026) từ mã QR/Barcode tem A6, URL hoặc chuỗi nhập tay. */
export function extractOrderCode(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  // Tách từ URL dạng https://.../track/YFSDH00000026 hoặc /orders/DH00000026
  const dhMatch = trimmed.toUpperCase().match(/(?:YFS)?(DH\d{6,12})\b/);
  if (dhMatch?.[1]) return dhMatch[1];
  const cleaned = trimmed
    .toUpperCase()
    .replace(/^HTTPS?:\/\/[^/]+\/(?:TRACK|ORDERS)\//, "")
    .replace(/[?#].*$/, "")
    .replace(/^#/, "")
    .replace(/^YFS(?!-)/, "")
    .trim();
  if (/^\d{1,8}$/.test(cleaned)) {
    return `DH${cleaned.padStart(8, "0")}`;
  }
  return cleaned;
}

/** Chuẩn hóa mã SKU / VTON / Vận đơn khi quét từ máy bắn laser hoặc camera điện thoại. */
export function extractScannedCode(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  if (/\/track\//i.test(trimmed) || /^(?:#|YFSDH|DH\d)/i.test(trimmed)) {
    return extractOrderCode(trimmed);
  }
  return trimmed.replace(/^#/, "").trim().toUpperCase();
}

/** Phân tích cú pháp nhân số lượng nhanh khi đóng gói kho: VD "10*YFS-W-AKB-007-XAM-M" hoặc "YFS-W-AKB-007-XAM-M x10". */
export function parseMultipliedSkuInput(raw: string): { code: string; multiplier: number } {
  const s = (raw || "").trim();
  if (!s) return { code: "", multiplier: 1 };
  const prefixMatch = s.match(/^(\d{1,3})\s*[*xX]\s*(.+)$/);
  if (prefixMatch) {
    return {
      multiplier: Math.max(1, parseInt(prefixMatch[1], 10) || 1),
      code: extractScannedCode(prefixMatch[2]),
    };
  }
  const suffixMatch = s.match(/^(.+?)\s+(?:[*xX]\s*)(\d{1,3})$/);
  if (suffixMatch) {
    return {
      code: extractScannedCode(suffixMatch[1]),
      multiplier: Math.max(1, parseInt(suffixMatch[2], 10) || 1),
    };
  }
  const starSuffix = s.match(/^(.+?)\*(\d{1,3})$/);
  if (starSuffix) {
    return {
      code: extractScannedCode(starSuffix[1]),
      multiplier: Math.max(1, parseInt(starSuffix[2], 10) || 1),
    };
  }
  return { code: extractScannedCode(s), multiplier: 1 };
}

/** Phát âm báo tít ngắn + rung phản hồi xúc giác giả lập súng bắn mã vạch chuyên dụng. */
export function playScanFeedback() {
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    try {
      navigator.vibrate(70);
    } catch {
      // Bỏ qua trên trình duyệt không hỗ trợ
    }
  }
  if (typeof window !== "undefined") {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 1046;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      setTimeout(() => {
        osc.stop();
        void ctx.close();
      }, 85);
    } catch {
      // Bỏ qua nếu trình duyệt chặn autoplay audio
    }
  }
}

/** Hiển thị mã vạch 1D chuẩn công nghiệp Code 128 thật (đọc được bằng cả máy quét laser và camera điện thoại). */
export function Code128Barcode({
  value,
  height = 46,
  width = 1.8,
  displayValue = false,
  className = "",
}: {
  value: string;
  height?: number;
  width?: number;
  displayValue?: boolean;
  className?: string;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!svgRef.current || !value) return;
    try {
      JsBarcode(svgRef.current, value, {
        format: "CODE128",
        width,
        height,
        displayValue,
        margin: 0,
        background: "transparent",
        lineColor: "#0f172a",
      });
    } catch {
      // Fallback an toàn nếu chuỗi rỗng
    }
  }, [value, height, width, displayValue]);

  return (
    <svg
      ref={svgRef}
      aria-label={`Mã vạch Code 128 ${value}`}
      className={`mx-auto max-w-full ${className}`}
    />
  );
}

/**
 * Bộ quét mã QR & Barcode 1D (Code 128 / EAN-13) bằng Camera điện thoại hoặc Webcam máy tính.
 * Hỗ trợ thêm chọn ảnh chụp tem vận đơn / thẻ bài từ máy để đối soát ngay cả khi máy bàn không có camera.
 */
export function CameraBarcodeScanner({
  open,
  onScan,
  onClose,
  title = "Quét mã vạch / QR bằng Camera",
  hint = "Hướng camera vào mã QR hoặc mã vạch Code 128 trên tem kiện hàng / thẻ bài sản phẩm",
  continuous = false,
}: {
  open: boolean;
  onScan: (decodedText: string) => void;
  onClose: () => void;
  title?: string;
  hint?: string;
  continuous?: boolean;
}) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const readerId = `yfs-qr-reader-${rawId}`;
  const fileDecoderId = `yfs-qr-file-${rawId}`;
  const scannerRef = useRef<{ stop: () => Promise<void>; clear: () => void; isScanning?: boolean } | null>(null);
  const lastScanRef = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const onScanRef = useRef(onScan);
  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  const [cameras, setCameras] = useState<Array<{ id: string; label: string }>>([]);
  const [selectedCamera, setSelectedCamera] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [lastDetected, setLastDetected] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    const boot = async () => {
      setStarting(true);
      setError(null);
      try {
        const mod = await import("html5-qrcode");
        if (cancelled) return;
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = mod;

        try {
          const list = await Html5Qrcode.getCameras();
          if (!cancelled && list && list.length > 0) {
            setCameras(list.map((c) => ({ id: c.id, label: c.label || `Camera ${c.id.slice(0, 5)}` })));
          }
        } catch {
          // Vẫn thử start với facingMode environment
        }

        const instance = new Html5Qrcode(readerId, {
          verbose: false,
          formatsToSupport: [
            Html5QrcodeSupportedFormats.QR_CODE,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
          ],
        });
        scannerRef.current = instance;

        const target = selectedCamera ? selectedCamera : { facingMode: "environment" };
        await instance.start(
          target,
          {
            fps: 12,
            qrbox: (viewW: number, viewH: number) => ({
              width: Math.max(180, Math.min(300, Math.floor(viewW * 0.82))),
              height: Math.max(120, Math.min(200, Math.floor(viewH * 0.6))),
            }),
          },
          (decodedText: string) => {
            const clean = decodedText.trim();
            if (!clean) return;
            const now = Date.now();
            if (lastScanRef.current.text === clean && now - lastScanRef.current.at < 1800) {
              return;
            }
            lastScanRef.current = { text: clean, at: now };
            setLastDetected(clean);
            playScanFeedback();
            onScanRef.current(clean);
            if (!continuous) {
              onClose();
            }
          },
          () => {
            // Bỏ qua frame chưa có mã
          },
        );
      } catch (e) {
        if (!cancelled) {
          const msg =
            e instanceof Error && /permission|notallowed/i.test(e.message)
              ? "Trình duyệt chưa được cấp quyền Camera. Vui lòng cấp quyền hoặc chọn ảnh chụp mã vạch bên dưới."
              : "Không mở được Camera trực tiếp (cần HTTPS hoặc localhost). Bạn vẫn có thể chọn ảnh chụp tem mã vạch bên dưới hoặc nhập mã tay.";
          setError(msg);
        }
      } finally {
        if (!cancelled) setStarting(false);
      }
    };

    void boot();

    return () => {
      cancelled = true;
      const cur = scannerRef.current;
      scannerRef.current = null;
      if (cur) {
        Promise.resolve()
          .then(() => (cur.isScanning ? cur.stop() : undefined))
          .catch(() => {})
          .finally(() => {
            try {
              cur.clear();
            } catch {
              // ignore
            }
          });
      }
    };
  }, [open, readerId, selectedCamera, continuous, onClose]);

  const handleScanImageFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const mod = await import("html5-qrcode");
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = mod;
      const fileScanner = new Html5Qrcode(fileDecoderId, {
        verbose: false,
        formatsToSupport: [
          Html5QrcodeSupportedFormats.QR_CODE,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.EAN_13,
        ],
      });
      const decoded = await fileScanner.scanFile(file, false);
      fileScanner.clear();
      if (decoded?.trim()) {
        setLastDetected(decoded.trim());
        playScanFeedback();
        onScanRef.current(decoded.trim());
        if (!continuous) onClose();
      }
    } catch {
      setError("Không nhận diện được mã QR hoặc Barcode 1D trong ảnh vừa chọn. Hãy thử ảnh rõ nét hơn.");
    }
  };

  if (!open) return null;

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-muted px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-xs font-bold text-foreground">
          <ScanLine className="h-4 w-4 text-accent-hover" />
          <span>{title}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {cameras.length > 1 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1 px-2 text-[11px]"
              onClick={() => {
                const idx = cameras.findIndex((c) => c.id === selectedCamera);
                const next = cameras[(idx + 1) % cameras.length];
                if (next) setSelectedCamera(next.id);
              }}
            >
              <RefreshCw className="h-3 w-3" /> Đổi camera
            </Button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng máy quét camera"
            className="rounded-md p-1 text-muted-foreground hover:bg-surface hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="p-3 space-y-2.5">
        <div className="relative mx-auto max-w-md overflow-hidden rounded-lg bg-primary text-primary-foreground">
          <div id={readerId} className="min-h-52 w-full" />
          <div id={fileDecoderId} className="hidden" />
          {starting && (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-primary-foreground/80">
              <Camera className="h-4 w-4 animate-pulse" />
              <span>Đang khởi động ống kính quét mã...</span>
            </div>
          )}
        </div>

        <p className="text-center text-[11px] text-muted-foreground">{hint}</p>

        {lastDetected && (
          <div className="rounded-lg border border-success/30 bg-success-subtle px-3 py-1.5 text-center font-mono text-xs font-semibold text-success">
            Đã quét nhận: {lastDetected}
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-lg bg-destructive-subtle px-3 py-2 text-xs font-medium text-destructive">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface-muted px-3 py-2 text-xs font-semibold text-foreground hover:bg-accent-subtle">
            <ImageUp className="h-3.5 w-3.5" />
            <span>Quét từ ảnh chụp tem / thư viện</span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => {
                void handleScanImageFile(e.target.files?.[0]);
                e.currentTarget.value = "";
              }}
            />
          </label>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} className="text-xs">
            Đóng camera
          </Button>
        </div>
      </div>
    </div>
  );
}
