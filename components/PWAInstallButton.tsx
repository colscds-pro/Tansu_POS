import React, { useState } from 'react';
import { usePWAInstall } from './usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'sidebar' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuideModal(true);
    }
  };

  // Show button when beforeinstallprompt is captured OR on iOS Safari OR in Maintenance card
  if (!isInstallable && !isIOS && variant === 'sidebar') {
    return null;
  }

  return (
    <>
      {variant === 'sidebar' ? (
        <button
          onClick={handleClick}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-3 mb-3 rounded-xl bg-[#26a269] hover:bg-[#1f8a58] text-white font-black text-[9px] uppercase tracking-widest shadow-lg transition-all active:scale-95"
        >
          <span>📲</span>
          <span>Install Aplikasi ke HP</span>
        </button>
      ) : (
        <button
          onClick={handleClick}
          className="w-full md:w-auto px-6 py-4 bg-[#26a269] hover:bg-[#1f8a58] text-white rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-xl transition-all active:scale-95 flex items-center justify-center gap-2"
        >
          <span>📲</span>
          <span>Install Aplikasi ke HP</span>
        </button>
      )}

      {showGuideModal && (
        <div
          className="fixed inset-0 z-[1100] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="w-full max-w-sm bg-white rounded-[32px] p-8 shadow-2xl text-slate-900 border border-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-2xl bg-[#26a269]/10 text-[#26a269] flex items-center justify-center text-2xl mb-4">
              📲
            </div>
            <h3 className="text-lg font-black uppercase tracking-tight text-slate-900">
              {isIOS ? 'Install di iPhone / iPad' : 'Install Aplikasi ke HP'}
            </h3>
            {isIOS ? (
              <ol className="mt-3 space-y-2 text-xs font-semibold text-slate-600 list-decimal ml-4 leading-relaxed">
                <li>Ketuk tombol <strong>Share</strong> (ikon kotak dengan panah ke atas) di bar Safari.</li>
                <li>Gulir ke bawah dan pilih <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>.</li>
                <li>Ketuk <strong>Tambah</strong> untuk menjalankan mode layar penuh.</li>
              </ol>
            ) : (
              <p className="mt-3 text-xs font-semibold text-slate-600 leading-relaxed">
                Buka menu browser (⋮) di pojok kanan atas lalu pilih <strong>Install app</strong> atau <strong>Tambahkan ke layar utama</strong>.
              </p>
            )}
            <button
              onClick={() => setShowGuideModal(false)}
              className="mt-6 w-full py-3.5 bg-slate-900 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest"
            >
              Tutup
            </button>
          </div>
        </div>
      )}
    </>
  );
};
