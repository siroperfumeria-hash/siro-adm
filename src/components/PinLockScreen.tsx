import React, { useState, useEffect, useRef } from 'react';
import { Lock, Unlock, Delete, AlertCircle, LogOut } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { authHeaders } from '../utils/safeFetch';

interface PinLockScreenProps {
  title?: string;
  subtitle?: string;
  moduleName?: string;
  onUnlockSuccess: () => void;
  onLogout?: () => void;
}

const KEYPAD_KEYS = [
  { num: '1', letters: '' },
  { num: '2', letters: 'ABC' },
  { num: '3', letters: 'DEF' },
  { num: '4', letters: 'GHI' },
  { num: '5', letters: 'JKL' },
  { num: '6', letters: 'MNO' },
  { num: '7', letters: 'PQRS' },
  { num: '8', letters: 'TUV' },
  { num: '9', letters: 'WXYZ' },
];

export default function PinLockScreen({
  title = 'Control de Acceso',
  subtitle = 'Ingrese su PIN fijo de 4 dígitos para desbloquear la estación de trabajo',
  moduleName = 'Ventas',
  onUnlockSuccess,
  onLogout
}: PinLockScreenProps) {
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Read current active user name if exists
  const [userName, setUserName] = useState<string>('');

  useEffect(() => {
    try {
      const stored = localStorage.getItem('erp_current_user');
      if (stored) {
        const u = JSON.parse(stored);
        if (u && (u.name || u.username)) {
          setUserName(u.name || u.username);
        }
      }
    } catch {}
  }, []);

  // Always keep focus on invisible input for keyboard support
  useEffect(() => {
    inputRef.current?.focus();
  }, [pinInput]);

  const attemptUnlock = async (pinValue: string) => {
    const sanitized = pinValue.replace(/\D/g, '').slice(0, 4);
    if (!/^\d{4}$/.test(sanitized)) {
      setPinError(true);
      setErrorMessage('Ingrese un código PIN de exactamente 4 dígitos');
      return;
    }

    setIsSubmitting(true);
    setPinError(false);
    setErrorMessage('');

    try {
      const res = await fetch('/api/auth/verify-pin', {
        method: 'POST',
        credentials: 'same-origin',
        headers: authHeaders({
          'Content-Type': 'application/json'
        }),
        body: JSON.stringify({ pin: sanitized })
      });

      const data = await res.json().catch(() => null);
      if (res.ok && data?.valid) {
        sessionStorage.setItem('pos_is_unlocked', 'true');
        onUnlockSuccess();
        return;
      }

      setPinError(true);
      setErrorMessage(
        data?.error ||
          (res.status === 429
            ? 'Demasiados intentos fallidos. Espere antes de reintentar.'
            : 'PIN incorrecto. Intente nuevamente.')
      );
      setTimeout(() => {
        setPinInput('');
        setPinError(false);
        setErrorMessage('');
        inputRef.current?.focus();
      }, 1500);
    } catch (e: any) {
      console.warn('Error during unlock verification:', e);
      setPinError(true);
      setErrorMessage('No se pudo validar el PIN con el servidor local.');
      setTimeout(() => {
        setPinInput('');
        setPinError(false);
        setErrorMessage('');
        inputRef.current?.focus();
      }, 1500);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleKeyPress = (num: string) => {
    if (isSubmitting) return;
    if (pinInput.length < 4) {
      const nextPin = (pinInput + num).slice(0, 4);
      setPinInput(nextPin);
      setPinError(false);
      if (nextPin.length === 4) {
        attemptUnlock(nextPin);
      }
    }
  };

  const handleBackspace = () => {
    if (isSubmitting) return;
    setPinInput(prev => prev.slice(0, -1));
    setPinError(false);
  };

  const handleClear = () => {
    if (isSubmitting) return;
    setPinInput('');
    setPinError(false);
    setErrorMessage('');
    inputRef.current?.focus();
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    attemptUnlock(pinInput);
  };

  return (
    <div className="flex items-center justify-center min-h-[68vh] w-full px-4 py-8 font-sans select-none">
      <motion.div
        initial={{ opacity: 0, scale: 0.98, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[360px] bg-white rounded-3xl border border-slate-200/80 shadow-xl shadow-slate-900/5 p-7 flex flex-col items-center relative overflow-hidden"
      >
        {/* Subtle decorative top glow */}
        <div className="absolute top-0 inset-x-0 h-28 bg-gradient-to-b from-slate-100/70 via-slate-50/40 to-transparent pointer-events-none" />

        {/* Minimal Lock Icon */}
        <div className="relative mb-3">
          <div className="w-11 h-11 rounded-2xl bg-slate-900 text-white flex items-center justify-center shadow-md shadow-slate-900/10">
            <Lock size={19} className="text-slate-100" />
          </div>
          <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white" />
        </div>

        {/* Header Text */}
        <h2 className="text-base font-bold text-slate-900 tracking-tight text-center">
          {title}
        </h2>
        <p className="text-xs text-slate-500 text-center mt-1 leading-relaxed max-w-[260px]">
          {subtitle}
        </p>

        {userName && (
          <div className="mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-[11px] font-medium text-slate-700">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <span>{userName}</span>
          </div>
        )}

        <form onSubmit={handleFormSubmit} autoComplete="off" className="w-full flex flex-col items-center mt-5">
          {/* Invisible keyboard listener */}
          <input
            ref={inputRef}
            type="password"
            name="sigma-pos-pin-unlock"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={4}
            value={pinInput}
            onChange={(e) => {
              const val = e.target.value.replace(/\D/g, '').slice(0, 4);
              setPinInput(val);
              setPinError(false);
              if (val.length === 4) {
                attemptUnlock(val);
              }
            }}
            className="sr-only"
            autoFocus
            aria-label="Código PIN de 4 dígitos"
          />

          {/* Elegant Discrete PIN Dots Visualizer */}
          <motion.div
            animate={{
              x: pinError ? [-8, 8, -6, 6, -3, 3, 0] : 0
            }}
            transition={{ duration: 0.4 }}
            onClick={() => inputRef.current?.focus()}
            className="flex items-center justify-center gap-3.5 my-3 cursor-pointer py-1"
          >
            {[0, 1, 2, 3].map((idx) => {
              const isFilled = pinInput.length > idx;
              return (
                <motion.div
                  key={idx}
                  animate={{
                    scale: isFilled ? [1, 1.2, 1] : 1
                  }}
                  transition={{ duration: 0.15 }}
                  className={`w-3.5 h-3.5 rounded-full transition-all duration-200 ${
                    pinError
                      ? 'bg-rose-500 scale-110 shadow-xs shadow-rose-500/20'
                      : isFilled
                      ? 'bg-slate-900 scale-105 shadow-xs'
                      : 'bg-slate-200 ring-1 ring-slate-300/40'
                  }`}
                />
              );
            })}
          </motion.div>

          {/* Feedback error alert */}
          <div className="h-5 flex items-center justify-center">
            <AnimatePresence>
              {pinError && (
                <motion.p
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="text-xs text-rose-600 font-medium flex items-center gap-1.5"
                >
                  <AlertCircle size={13} className="shrink-0" />
                  <span>{errorMessage || 'PIN incorrecto'}</span>
                </motion.p>
              )}
            </AnimatePresence>
          </div>

          {/* Sleek Minimalist Keypad */}
          <div className="grid grid-cols-3 gap-2.5 w-full max-w-[250px] mt-2">
            {KEYPAD_KEYS.map((item) => (
              <button
                key={item.num}
                type="button"
                onClick={() => handleKeyPress(item.num)}
                className="h-13 rounded-2xl bg-slate-50/80 hover:bg-slate-100/90 active:bg-slate-200/80 active:scale-95 text-slate-800 transition-all duration-150 flex flex-col items-center justify-center border border-slate-200/60 shadow-2xs cursor-pointer"
              >
                <span className="text-base font-semibold leading-none">{item.num}</span>
                {item.letters && (
                  <span className="text-[8px] font-semibold tracking-wider text-slate-400 mt-0.5">
                    {item.letters}
                  </span>
                )}
              </button>
            ))}

            {/* Bottom Row: Clear, 0, Backspace */}
            <button
              type="button"
              onClick={handleClear}
              className="h-13 rounded-2xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 active:scale-95 text-[11px] font-semibold transition cursor-pointer flex items-center justify-center uppercase tracking-wider"
            >
              Borrar
            </button>

            <button
              type="button"
              onClick={() => handleKeyPress('0')}
              className="h-13 rounded-2xl bg-slate-50/80 hover:bg-slate-100/90 active:bg-slate-200/80 active:scale-95 text-slate-800 transition-all duration-150 flex flex-col items-center justify-center border border-slate-200/60 shadow-2xs cursor-pointer"
            >
              <span className="text-base font-semibold leading-none">0</span>
              <span className="text-[8px] font-semibold tracking-wider text-slate-400 mt-0.5">+</span>
            </button>

            <button
              type="button"
              onClick={handleBackspace}
              className="h-13 rounded-2xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 active:scale-95 transition cursor-pointer flex items-center justify-center"
              aria-label="Retroceder"
            >
              <Delete size={17} />
            </button>
          </div>

          {/* Action button */}
          <button
            type="submit"
            disabled={isSubmitting || pinInput.length !== 4}
            className="w-full mt-4 py-2.5 px-4 bg-slate-900 hover:bg-slate-800 active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-xl transition shadow-xs flex items-center justify-center gap-2 cursor-pointer"
          >
            <Unlock size={14} />
            <span>Desbloquear con PIN (4 dígitos)</span>
          </button>

          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="w-full mt-2 py-2 px-4 text-slate-500 hover:text-rose-600 text-xs font-semibold rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut size={13} />
              <span>Cerrar Sesión</span>
            </button>
          )}
        </form>
      </motion.div>
    </div>
  );
}
