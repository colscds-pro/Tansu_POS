import React, { useState } from 'react';
import { Attendance } from '../types';
import { useApp } from '../store';

interface UnclosedShiftModalProps {
  hangingShift: Attendance;
  onApproved?: (message: string) => void;
  onDismiss?: () => void;
  allowDismiss?: boolean;
}

export const UnclosedShiftModal: React.FC<UnclosedShiftModalProps> = ({
  hangingShift,
  onApproved,
  onDismiss,
  allowDismiss = false,
}) => {
  const { outlets, approveAndClosePreviousShift, logout } = useApp();
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const outletName =
    outlets.find(o => o.id === hangingShift.outletId)?.name || hangingShift.outletId || '-';

  const clockInObj = new Date(hangingShift.clockIn);
  const formattedClockInDate = isNaN(clockInObj.getTime())
    ? String(hangingShift.date)
    : clockInObj.toLocaleDateString('id-ID', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
  const formattedClockInTime = isNaN(clockInObj.getTime())
    ? '--:--'
    : clockInObj.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    setIsSubmitting(true);
    try {
      const res = await approveAndClosePreviousShift(hangingShift.id, pin);
      if (res.success) {
        setPin('');
        onApproved?.(res.message);
      } else {
        setErrorMsg(res.message);
      }
    } catch (err) {
      setErrorMsg('Gagal memproses approval. Silakan coba lagi.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[900] bg-slate-950/90 backdrop-blur-xl flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-[36px] md:rounded-[44px] w-full max-w-lg shadow-2xl overflow-hidden border-2 border-rose-200 animate-in zoom-in-95">
        <div className="bg-rose-600 px-6 py-5 text-white flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-white/20 flex items-center justify-center text-2xl shrink-0">
              🔒
            </div>
            <div>
              <p className="text-[9px] font-black uppercase tracking-[0.25em] text-rose-100">
                Peringatan Audit Shift
              </p>
              <h3 className="text-sm md:text-base font-black uppercase tracking-tight leading-snug mt-0.5">
                Shift Sebelumnya Belum Ditutup — Membutuhkan Approval Pemilik / Manager
              </h3>
            </div>
          </div>
          {allowDismiss && onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center text-sm shrink-0"
            >
              ✕
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-6 md:p-8 space-y-5">
          <div className="p-4 bg-rose-50 border border-rose-100 rounded-2xl text-[11px] font-bold text-rose-800 leading-relaxed">
            Akun kasir tidak dapat membuka shift baru atau melakukan transaksi POS sebelum shift yang menggantung dari hari sebelumnya ditutup melalui approval Pemilik atau Manager.
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-3xl p-5 space-y-3">
            <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
              Detail Shift Menggantung
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-[8px] font-black text-slate-400 uppercase">Nama Kasir</p>
                <p className="font-black text-slate-900 uppercase mt-0.5">{hangingShift.staffName}</p>
              </div>
              <div>
                <p className="text-[8px] font-black text-slate-400 uppercase">Cabang</p>
                <p className="font-black text-indigo-600 uppercase mt-0.5">{outletName}</p>
              </div>
              <div className="sm:col-span-2 pt-2 border-t border-slate-200/70">
                <p className="text-[8px] font-black text-slate-400 uppercase">Tanggal & Jam Masuk (Clock-In)</p>
                <p className="font-black text-rose-600 mt-0.5">
                  {formattedClockInDate} • {formattedClockInTime} WIB
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider block ml-1">
              Verifikasi PIN / Password Pemilik atau Manager
            </label>
            <div className="relative">
              <input
                type={showPin ? 'text' : 'password'}
                autoFocus
                value={pin}
                onChange={e => {
                  setPin(e.target.value);
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="Masukkan PIN / Password Pemilik atau Manager..."
                className="w-full p-4 pr-14 bg-slate-50 border-2 border-slate-200 rounded-2xl font-black text-sm text-slate-900 outline-none focus:border-rose-500 transition-all"
              />
              <button
                type="button"
                onClick={() => setShowPin(v => !v)}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] font-black uppercase text-slate-400 hover:text-slate-700"
              >
                {showPin ? 'HIDE' : 'SHOW'}
              </button>
            </div>
            {errorMsg && (
              <p className="text-[11px] font-black text-rose-600 ml-1">{errorMsg}</p>
            )}
          </div>

          <div className="flex flex-col gap-2.5 pt-2">
            <button
              type="submit"
              disabled={isSubmitting || !pin.trim()}
              className="w-full py-4 bg-slate-900 hover:bg-rose-600 disabled:opacity-40 text-white rounded-2xl font-black text-[11px] uppercase tracking-widest shadow-xl transition-all active:scale-95"
            >
              {isSubmitting ? 'MEMVERIFIKASI...' : 'VERIFIKASI & TUTUP SHIFT LAMA ✓'}
            </button>
            <button
              type="button"
              onClick={logout}
              className="w-full py-3 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-2xl font-black text-[10px] uppercase tracking-widest transition-all"
            >
              Logout / Ganti Akun
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
