import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';

interface QrCodeBoxProps {
  value: string;
  size?: number;
  label?: string;
  downloadName?: string;
}

export const QrCodeBox: React.FC<QrCodeBoxProps> = ({
  value,
  size = 148,
  label,
  downloadName = 'kpfs-qr.png',
}) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    void import('qrcode')
      .then(({ default: QRCode }) => QRCode.toDataURL(value, {
        width: size * 2,
        margin: 2,
        color: { dark: '#0B0F19', light: '#FFFFFF' },
      }))
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        className="flex items-center justify-center rounded-xl border border-white/10 bg-white/5 text-[10px] text-slate-400"
        style={{ width: size, height: size }}
      >
        QR...
      </div>
    );
  }

  return (
    <div className="inline-flex flex-col items-center gap-2">
      <div className="rounded-xl bg-white p-2 shadow-lg">
        <img
          src={dataUrl}
          alt={label ? `QR Code for ${label}` : 'QR Code'}
          width={size}
          height={size}
          className="block rounded-md"
        />
      </div>
      <a
        href={dataUrl}
        download={downloadName}
        className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-300 hover:bg-white/10 hover:text-white"
      >
        <Download className="h-3 w-3 text-[#0DC0E8]" />
        Save QR PNG
      </a>
    </div>
  );
};
