import { useCallback, useEffect, useRef, useState } from 'react';
import { Crosshair, Disc, Settings, Volume2, VolumeX } from 'lucide-react';
import {
  detectHardwareCapabilities,
  RoletaCameraMode,
  RoletaCameraPreset,
  RoletaQualityMode,
  RoletaViewport,
  RoletaViewportHandle,
} from './three/RoletaViewport';
import { DEFAULT_WHEEL_SLICES, WheelSlice } from './types/roleta';
import { roletaAudio } from './three/roletaAudio';
import { RevealModal } from './components/RevealModal';
import { SettingsModal } from './components/SettingsModal';

export default function App() {
  const viewportRef = useRef<RoletaViewportHandle | null>(null);

  const [slices, setSlices] = useState<WheelSlice[]>(DEFAULT_WHEEL_SLICES);
  const [winner, setWinner] = useState<WheelSlice | null>(null);
  const [activeCamera, setActiveCamera] = useState<RoletaCameraPreset>('front');
  const [cameraMode, setCameraMode] = useState<RoletaCameraMode>('firstPerson');
  const [qualityMode, setQualityMode] = useState<RoletaQualityMode>(() =>
    detectHardwareCapabilities().isLowEnd ? 'low' : 'high'
  );
  const [pointerLocked, setPointerLocked] = useState(false);
  const [muted, setMuted] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportingGlb, setExportingGlb] = useState(false);
  const [removeSortedItem, setRemoveSortedItem] = useState(false);

  const [hasInteracted, setHasInteracted] = useState(false);

  const isMobileDevice = () => {
    if (typeof window === 'undefined') return false;
    return (
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
      window.innerWidth < 900
    );
  };

  const [isMobile, setIsMobile] = useState(isMobileDevice);
  const [dismissedPortraitNotice, setDismissedPortraitNotice] = useState(false);
  const isPortrait =
    isMobile && typeof window !== 'undefined' && window.innerHeight > window.innerWidth && !dismissedPortraitNotice;

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(isMobileDevice());
    };
    window.addEventListener('resize', checkMobile);
    window.addEventListener('orientationchange', checkMobile);
    return () => {
      window.removeEventListener('resize', checkMobile);
      window.removeEventListener('orientationchange', checkMobile);
    };
  }, []);

  const handleSpin = useCallback(() => {
    setWinner(null);
    viewportRef.current?.spin();
  }, []);

  const handleSpinStart = useCallback(() => {}, []);

  const handleSpinComplete = useCallback((result: WheelSlice) => {
    setWinner(result);
    if (removeSortedItem && slices.length > 2) {
      setSlices((prev) => prev.filter((s) => s.id !== result.id));
    }
  }, [removeSortedItem, slices.length]);

  const handleCameraChange = useCallback((preset: RoletaCameraPreset) => {
    setActiveCamera(preset);
    setCameraMode('orbit');
    roletaAudio.playUiClick();
    viewportRef.current?.setCameraPreset(preset);
  }, []);

  const handleToggleCameraMode = useCallback(() => {
    roletaAudio.playUiClick();
    setCameraMode((prev) => (prev === 'firstPerson' ? 'orbit' : 'firstPerson'));
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      roletaAudio.setMuted(next);
      if (!next) {
        roletaAudio.unlock();
      }
      return next;
    });
  }, []);

  const handleExportGlb = useCallback(async () => {
    if (exportingGlb) return;
    setExportingGlb(true);
    try {
      await viewportRef.current?.exportGlb();
    } finally {
      setExportingGlb(false);
    }
  }, [exportingGlb]);

  const handleExportPng = useCallback(() => {
    viewportRef.current?.exportPng();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (settingsOpen || winner) {
        if (e.code === 'Space') {
          e.preventDefault();
        }
        if (e.key === 'Escape' || (winner && !settingsOpen && e.key === 'Enter')) {
          setSettingsOpen(false);
          setWinner(null);
        }
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        setHasInteracted(true);
      }

      if (e.code === 'Space') {
        e.preventDefault();
        handleSpin();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSpin, settingsOpen, winner]);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#06151c] text-slate-100 select-none">
      {/* Full-viewport 3D Christmas Wheel Diorama */}
      <RoletaViewport
        ref={viewportRef}
        slices={slices}
        winner={winner}
        cameraMode={cameraMode}
        qualityMode={qualityMode}
        uiBlocked={settingsOpen}
        onSpinStart={handleSpinStart}
        onSpinComplete={handleSpinComplete}
        onHubClick={() => {
          setWinner(null);
          handleSpin();
        }}
        onDismissReveal={() => setWinner(null)}
        onPointerLockChange={setPointerLocked}
      />

      {/* Mobile Landscape Recommendation Overlay */}
      {isPortrait && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6 backdrop-blur-sm select-none">
          <div className="max-w-md text-center rounded-2xl border border-amber-400/40 bg-[#0a1b24] p-6 shadow-2xl">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#7c1616] text-amber-300 border border-amber-400/50">
              <span className="text-2xl">📱↔️</span>
            </div>
            <h2 className="text-xl font-bold text-white mb-2">Modo Paisagem Recomendado</h2>
            <p className="text-sm text-slate-300 mb-6">
              Para uma experiência ideal no celular, vire o aparelho para a horizontal (modo paisagem). Assim você terá espaço perfeito para a vila 3D e os controles!
            </p>
            <button
              type="button"
              onClick={() => setDismissedPortraitNotice(true)}
              className="w-full rounded-xl bg-gradient-to-r from-[#7c1616] to-[#991b1b] py-3 text-sm font-semibold text-amber-100 shadow-lg border border-amber-400/40 hover:brightness-110 transition-all"
            >
              Continuar Assim Mesmo
            </button>
          </div>
        </div>
      )}

      {/* Mobile On-Screen First-Person Controls */}
      {isMobile && cameraMode === 'firstPerson' && !winner && !settingsOpen && (
        <>
          {/* Bottom-Left D-Pad (Movement WASD) */}
          <div className="pointer-events-auto fixed bottom-6 left-6 z-20 grid grid-cols-3 gap-1.5 w-36 h-24 select-none">
            <div />
            <button
              type="button"
              onTouchStart={(e) => {
                e.preventDefault();
                setHasInteracted(true);
                viewportRef.current?.setFirstPersonKey('KeyW', true);
              }}
              onTouchEnd={(e) => {
                e.preventDefault();
                viewportRef.current?.setFirstPersonKey('KeyW', false);
              }}
              onMouseDown={() => {
                setHasInteracted(true);
                viewportRef.current?.setFirstPersonKey('KeyW', true);
              }}
              onMouseUp={() => viewportRef.current?.setFirstPersonKey('KeyW', false)}
              className="flex items-center justify-center rounded-xl border border-amber-400/40 bg-[#7c1616]/90 text-amber-100 shadow-lg active:scale-95 active:bg-[#991b1b] text-base font-bold"
            >
              ▲
            </button>
            <div />
            <button
              type="button"
              onTouchStart={(e) => {
                e.preventDefault();
                setHasInteracted(true);
                viewportRef.current?.setFirstPersonKey('KeyA', true);
              }}
              onTouchEnd={(e) => {
                e.preventDefault();
                viewportRef.current?.setFirstPersonKey('KeyA', false);
              }}
              onMouseDown={() => {
                setHasInteracted(true);
                viewportRef.current?.setFirstPersonKey('KeyA', true);
              }}
              onMouseUp={() => viewportRef.current?.setFirstPersonKey('KeyA', false)}
              className="flex items-center justify-center rounded-xl border border-amber-400/40 bg-[#7c1616]/90 text-amber-100 shadow-lg active:scale-95 active:bg-[#991b1b] text-base font-bold"
            >
              ◀
            </button>
            <button
              type="button"
              onTouchStart={(e) => {
                e.preventDefault();
                setHasInteracted(true);
                viewportRef.current?.setFirstPersonKey('KeyS', true);
              }}
              onTouchEnd={(e) => {
                e.preventDefault();
                viewportRef.current?.setFirstPersonKey('KeyS', false);
              }}
              onMouseDown={() => {
                setHasInteracted(true);
                viewportRef.current?.setFirstPersonKey('KeyS', true);
              }}
              onMouseUp={() => viewportRef.current?.setFirstPersonKey('KeyS', false)}
              className="flex items-center justify-center rounded-xl border border-amber-400/40 bg-[#7c1616]/90 text-amber-100 shadow-lg active:scale-95 active:bg-[#991b1b] text-base font-bold"
            >
              ▼
            </button>
            <button
              type="button"
              onTouchStart={(e) => {
                e.preventDefault();
                setHasInteracted(true);
                viewportRef.current?.setFirstPersonKey('KeyD', true);
              }}
              onTouchEnd={(e) => {
                e.preventDefault();
                viewportRef.current?.setFirstPersonKey('KeyD', false);
              }}
              onMouseDown={() => {
                setHasInteracted(true);
                viewportRef.current?.setFirstPersonKey('KeyD', true);
              }}
              onMouseUp={() => viewportRef.current?.setFirstPersonKey('KeyD', false)}
              className="flex items-center justify-center rounded-xl border border-amber-400/40 bg-[#7c1616]/90 text-amber-100 shadow-lg active:scale-95 active:bg-[#991b1b] text-base font-bold"
            >
              ▶
            </button>
          </div>

          {/* Bottom-Right Snowball Throw Button */}
          <div className="pointer-events-auto fixed bottom-6 right-6 z-20 select-none">
            <button
              type="button"
              onTouchStart={(e) => {
                e.preventDefault();
                setHasInteracted(true);
                viewportRef.current?.triggerFirstPersonThrow();
              }}
              onClick={() => {
                setHasInteracted(true);
                viewportRef.current?.triggerFirstPersonThrow();
              }}
              className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-amber-300 bg-gradient-to-br from-[#7c1616] to-[#991b1b] text-2xl shadow-xl active:scale-95 transition-transform"
              title="Jogar Bola de Neve"
              aria-label="Jogar Bola de Neve"
            >
              ❄️
            </button>
          </div>
        </>
      )}

      {/* Enhanced Professional Festive Crosshair & Reticle */}
      {cameraMode === 'firstPerson' && !winner && !settingsOpen && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-10 flex items-center justify-center"
        >
          <div className="relative flex h-10 w-10 items-center justify-center">
            {/* Center glowing crystal core */}
            <span className="absolute h-2 w-2 rounded-full bg-amber-300 shadow-[0_0_10px_#f59e0b,0_0_4px_#fff]" />
            {/* Outer precision ring */}
            <span className="absolute h-8 w-8 rounded-full border border-amber-300/60 shadow-[0_0_6px_rgba(245,158,11,0.4)]" />
            {/* Corner ticks / crosshairs */}
            <span className="absolute -top-1 h-2.5 w-0.5 rounded-full bg-amber-200 shadow-[0_0_4px_#f59e0b]" />
            <span className="absolute -bottom-1 h-2.5 w-0.5 rounded-full bg-amber-200 shadow-[0_0_4px_#f59e0b]" />
            <span className="absolute -left-1 h-0.5 w-2.5 rounded-full bg-amber-200 shadow-[0_0_4px_#f59e0b]" />
            <span className="absolute -right-1 h-0.5 w-2.5 rounded-full bg-amber-200 shadow-[0_0_4px_#f59e0b]" />
          </div>
        </div>
      )}

      {/* Usage Hint (Auto-hides once user interacts) */}
      {cameraMode === 'firstPerson' && !winner && !settingsOpen && !hasInteracted && (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-10 flex justify-center px-4">
          <p className="rounded-full border border-amber-300/25 bg-[#091821]/90 px-4 py-1.5 text-center text-xs font-medium text-slate-100 shadow-lg">
            {isMobile
              ? 'Use os botões na tela para andar e atirar'
              : pointerLocked
                ? 'WASD andar · Botão esquerdo lança bola de neve · Acerte o centro da roleta · ESC libera o mouse'
                : 'WASD andar · Clique esquerdo lança bola de neve · Arraste com botão direito ou clique para mirar no centro'}
          </p>
        </div>
      )}

      {/* Minimal Top Bar */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-10 flex items-center justify-end gap-6 px-6 py-4">
        <div className="pointer-events-auto flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleToggleCameraMode}
            aria-label={
              cameraMode === 'firstPerson'
                ? 'Mudar para visão da Roleta'
                : 'Mudar para 1ª Pessoa'
            }
            title={
              cameraMode === 'firstPerson'
                ? 'Mudar para visão da Roleta'
                : 'Explorar em 1ª Pessoa'
            }
            className="flex h-10 items-center gap-2 rounded-full border border-amber-400/50 bg-[#7c1616] px-3.5 text-xs font-medium text-amber-100 shadow-lg transition-colors hover:bg-[#991b1b] focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            {cameraMode === 'firstPerson' ? (
              <>
                <Disc className="h-3.5 w-3.5" />
                <span>Roleta</span>
              </>
            ) : (
              <>
                <Crosshair className="h-3.5 w-3.5" />
                <span>1ª Pessoa</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? 'Ativar som' : 'Silenciar som'}
            title={muted ? 'Ativar som' : 'Silenciar som'}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-amber-400/50 bg-[#7c1616] text-amber-100 shadow-lg transition-colors hover:bg-[#991b1b] focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Abrir configurações"
            title="Configurações"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-amber-400/50 bg-[#7c1616] text-amber-100 shadow-lg transition-colors hover:bg-[#991b1b] focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Result Reveal Modal */}
      <RevealModal
        winner={winner}
        onClose={() => setWinner(null)}
        onSpinAgain={handleSpin}
      />

      {/* Unified Settings Menu (Itens da Roleta, Câmera & Foto, Blender & .GLB) */}
      <SettingsModal
        open={settingsOpen}
        slices={slices}
        activeCamera={activeCamera}
        qualityMode={qualityMode}
        removeSortedItem={removeSortedItem}
        exportingGlb={exportingGlb}
        onClose={() => setSettingsOpen(false)}
        onUpdateSlices={setSlices}
        onRestoreDefaults={() => setSlices(DEFAULT_WHEEL_SLICES)}
        onSelectCamera={handleCameraChange}
        onSelectQuality={setQualityMode}
        onToggleRemoveSortedItem={setRemoveSortedItem}
        onExportPng={handleExportPng}
        onExportGlb={handleExportGlb}
      />
    </div>
  );
}
