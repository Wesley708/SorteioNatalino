import { useState } from 'react';
import {
  Box,
  Camera,
  Check,
  Copy,
  Download,
  Plus,
  RotateCcw,
  Terminal,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { FESTIVE_PALETTE, WheelSlice } from '../types/roleta';
import { RoletaCameraPreset, RoletaQualityMode } from '../three/RoletaViewport';

interface SettingsModalProps {
  open: boolean;
  slices: WheelSlice[];
  activeCamera: RoletaCameraPreset;
  qualityMode: RoletaQualityMode;
  removeSortedItem: boolean;
  exportingGlb: boolean;
  onClose: () => void;
  onUpdateSlices: (next: WheelSlice[]) => void;
  onRestoreDefaults: () => void;
  onSelectCamera: (preset: RoletaCameraPreset) => void;
  onSelectQuality: (mode: RoletaQualityMode) => void;
  onToggleRemoveSortedItem: (next: boolean) => void;
  onExportPng: () => void;
  onExportGlb: () => void;
}

type SettingsTab = 'items' | 'camera' | 'blender';

const CAMERA_OPTIONS: Array<{ id: RoletaCameraPreset; label: string; desc: string }> = [
  { id: 'front', label: 'Frontal', desc: 'Enquadramento clássico da roleta' },
  { id: 'studio', label: 'Estúdio', desc: 'Ângulo diagonal destacando profundidade 3D' },
  { id: 'elves', label: 'Duendes', desc: 'Foco nos personagens e trenó à esquerda' },
];

const ROLETA_BPY_SCRIPT = `import math
import bpy

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def make_mat(name, color, roughness=0.35, metallic=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat

def build_roleta_blender():
    clear_scene()
    walnut = make_mat("Nogueira", (0.11, 0.06, 0.04, 1.0), roughness=0.52)
    brass = make_mat("LataoPolido", (0.82, 0.62, 0.2, 1.0), roughness=0.2, metallic=0.94)
    red_enamel = make_mat("EsmalteVermelho", (0.72, 0.1, 0.12, 1.0), roughness=0.38)
    green_enamel = make_mat("EsmalteVerde", (0.04, 0.44, 0.22, 1.0), roughness=0.45)
    snow_mat = make_mat("NeveFresca", (0.78, 0.84, 0.9, 1.0), roughness=0.9)
    bulb_warm = make_mat("Lampada", (1.0, 0.85, 0.45, 1.0), 0.2, 0.0, (1.0, 0.78, 0.35, 1.0), 4.5)

    bpy.ops.mesh.primitive_torus_add(major_radius=3.15, minor_radius=0.26, major_segments=96, minor_segments=32, location=(0, 0, 3.35))
    rim = bpy.context.active_object
    rim.rotation_euler = (math.radians(90), 0, 0)
    rim.data.materials.append(walnut)

    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=2.95, depth=0.22, location=(0, 0, 3.35))
    disc = bpy.context.active_object
    disc.rotation_euler = (math.radians(90), 0, 0)
    disc.data.materials.append(red_enamel)

    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=0.68, depth=0.36, location=(0, -0.14, 3.35))
    hub = bpy.context.active_object
    hub.rotation_euler = (math.radians(90), 0, 0)
    hub.data.materials.append(brass)

    for i in range(24):
        ang = (i / 24.0) * math.pi * 2.0
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=0.09, location=(math.cos(ang)*3.15, -0.24, 3.35 + math.sin(ang)*3.15))
        bpy.context.active_object.data.materials.append(bulb_warm)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, 0.25))
    base = bpy.context.active_object
    base.scale = (4.8, 0.85, 0.5)
    base.data.materials.append(walnut)

    bpy.ops.mesh.primitive_circle_add(vertices=96, radius=24.0, fill_type="NGON", location=(0, 0, 0))
    bpy.context.active_object.data.materials.append(snow_mat)

    for side in (-1, 1):
        for tier in range(3):
            bpy.ops.mesh.primitive_cone_add(vertices=40, radius1=1.6 - tier * 0.35, depth=2.0, location=(side * 5.8, 3.2, 1.4 + tier * 1.15))
            bpy.context.active_object.data.materials.append(green_enamel)

    bpy.ops.export_scene.gltf(filepath="/output/roleta_natalina.glb", export_format="GLB")

if __name__ == "__main__":
    build_roleta_blender()`;

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
}

function ToggleSwitch({ checked, onChange, label, description }: ToggleSwitchProps) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-amber-400/30 bg-[#06151c] p-4 shadow-md">
      <div>
        <div className="text-sm font-semibold text-white">{label}</div>
        {description && <div className="mt-0.5 text-xs text-slate-300">{description}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-amber-400/50 transition-colors duration-200 ease-in-out focus:outline-none ${
          checked ? 'bg-[#7c1616]' : 'bg-slate-700'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-amber-300 shadow-lg ring-0 transition duration-200 ease-in-out ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

export function SettingsModal({
  open,
  slices,
  activeCamera,
  qualityMode,
  removeSortedItem,
  exportingGlb,
  onClose,
  onUpdateSlices,
  onRestoreDefaults,
  onSelectCamera,
  onSelectQuality,
  onToggleRemoveSortedItem,
  onExportPng,
  onExportGlb,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>('items');
  const [newLabel, setNewLabel] = useState('');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newLabel.trim();
    if (!trimmed) return;
    const paletteItem = FESTIVE_PALETTE[slices.length % FESTIVE_PALETTE.length];
    onUpdateSlices([
      ...slices,
      {
        id: `item-${Date.now()}`,
        label: trimmed,
        color: paletteItem.bg,
        textColor: paletteItem.text,
      },
    ]);
    setNewLabel('');
  };

  const handleRemove = (id: string) => {
    if (slices.length <= 2) return;
    onUpdateSlices(slices.filter((s) => s.id !== id));
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(ROLETA_BPY_SCRIPT);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in some iframe contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm select-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-amber-400/40 bg-[#0a1b24] text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-amber-400/25 bg-[#06151c] px-6 py-4">
          <h2 id="settings-title" className="font-display text-lg font-bold text-white">
            Configurações
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar configurações"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-400/40 bg-[#7c1616] text-amber-100 transition-all hover:bg-[#991b1b] active:scale-95"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Settings Tabs */}
        <div className="flex items-center gap-2 border-b border-amber-400/20 bg-[#071922] px-6 py-3">
          <button
            type="button"
            onClick={() => setTab('items')}
            className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition-all whitespace-nowrap ${
              tab === 'items'
                ? 'bg-gradient-to-r from-[#7c1616] to-[#991b1b] text-amber-100 border border-amber-400/50 shadow-lg'
                : 'text-slate-300 hover:bg-white/5 hover:text-white'
            }`}
          >
            Itens da Roleta ({slices.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('camera')}
            className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition-all whitespace-nowrap ${
              tab === 'camera'
                ? 'bg-gradient-to-r from-[#7c1616] to-[#991b1b] text-amber-100 border border-amber-400/50 shadow-lg'
                : 'text-slate-300 hover:bg-white/5 hover:text-white'
            }`}
          >
            Câmera & Foto
          </button>
          <button
            type="button"
            onClick={() => setTab('blender')}
            className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition-all whitespace-nowrap ${
              tab === 'blender'
                ? 'bg-gradient-to-r from-[#7c1616] to-[#991b1b] text-amber-100 border border-amber-400/50 shadow-lg'
                : 'text-slate-300 hover:bg-white/5 hover:text-white'
            }`}
          >
            Blender & .GLB
          </button>
        </div>

        {/* Tab 1: Itens da Roleta */}
        {tab === 'items' && (
          <>
            <div className="border-b border-amber-400/20 px-6 pt-4 pb-2">
              <ToggleSwitch
                checked={removeSortedItem}
                onChange={onToggleRemoveSortedItem}
                label="Excluir item sorteado automaticamente"
                description="Remove o desafio da roleta assim que ele é sorteado para não repetir."
              />
            </div>

            <form
              onSubmit={handleAdd}
              className="flex items-center gap-3 border-b border-amber-400/20 px-6 py-3.5"
            >
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Ex: Cantar música natalina..."
                maxLength={60}
                className="flex-1 rounded-xl border border-amber-400/30 bg-[#06151c] px-4 py-2.5 text-base text-white placeholder:text-slate-400 focus:border-amber-400 focus:outline-none shadow-inner"
              />
              <button
                type="submit"
                disabled={!newLabel.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#7c1616] to-[#991b1b] border border-amber-400/50 px-5 py-2.5 text-sm font-semibold text-amber-100 transition-all hover:brightness-110 disabled:opacity-50 whitespace-nowrap shrink-0 shadow-lg"
              >
                <Plus className="h-4 w-4" />
                Adicionar
              </button>
            </form>

            <div className="flex-1 space-y-2.5 overflow-y-auto px-6 py-4">
              {slices.map((slice) => (
                <div
                  key={slice.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-amber-400/20 bg-[#06151c] px-4 py-3 shadow-md"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className="h-4 w-4 shrink-0 rounded-full border border-amber-300/40 shadow-sm"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="truncate text-base font-medium text-slate-100">{slice.label}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemove(slice.id)}
                    disabled={slices.length <= 2}
                    title={slices.length <= 2 ? 'Mínimo de 2 itens' : 'Remover item'}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-500/20 hover:text-red-300 disabled:opacity-30"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-amber-400/25 bg-[#06151c] px-6 py-4">
              <button
                type="button"
                onClick={onRestoreDefaults}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-300 transition-colors hover:text-amber-300"
              >
                <RotateCcw className="h-4 w-4 text-amber-400" />
                Restaurar Itens Natalinos
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-amber-400/50 bg-[#7c1616] px-5 py-2 text-sm font-semibold text-amber-100 transition-all hover:bg-[#991b1b] shadow-lg"
              >
                Concluir
              </button>
            </div>
          </>
        )}

        {/* Tab 2: Câmera & Foto */}
        {tab === 'camera' && (
          <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
            <div>
              <h3 className="text-sm font-semibold text-amber-300">Ângulos predefinidos</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                {CAMERA_OPTIONS.map((cam) => {
                  const active = activeCamera === cam.id;
                  return (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => {
                        onSelectCamera(cam.id);
                        onClose();
                      }}
                      className={`rounded-xl border p-4 text-left transition-all ${
                        active
                          ? 'border-amber-400 bg-[#7c1616]/30 text-white shadow-lg'
                          : 'border-amber-400/20 bg-[#06151c] text-slate-200 hover:border-amber-400/40 hover:text-white'
                      }`}
                    >
                      <div className="text-base font-semibold text-white">{cam.label}</div>
                      <div className="mt-1 text-xs text-slate-300">{cam.desc}</div>
                    </button>
                  );
                })}
              </div>
              <p className="mt-3 text-xs text-slate-300">
                Você também pode arrastar livremente na cena para girar 360° e explorar toda a vila natalina.
              </p>
            </div>

            <div className="border-t border-amber-400/20 pt-5">
              <h3 className="text-sm font-semibold text-amber-300">Desempenho & Otimização</h3>
              <p className="mt-1 text-xs text-slate-300">
                Ajuste os gráficos para garantir 60 FPS fluídos mesmo em computadores bem fraquinhos.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => onSelectQuality('low')}
                  className={`rounded-xl border p-4 text-left transition-all ${
                    qualityMode === 'low'
                      ? 'border-amber-400 bg-[#7c1616]/30 text-white shadow-lg'
                      : 'border-amber-400/20 bg-[#06151c] text-slate-200 hover:border-amber-400/40 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2 text-base font-semibold text-amber-300">
                    <Zap className="h-4 w-4" />
                    <span>Modo Leve{qualityMode === 'low' ? ' (Ativado)' : ''}</span>
                  </div>
                  <div className="mt-1.5 text-xs text-slate-300">
                    Otimizado para computadores fracos, placas integradas e notebooks (60 FPS leve).
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectQuality('high')}
                  className={`rounded-xl border p-4 text-left transition-all ${
                    qualityMode === 'high'
                      ? 'border-amber-400 bg-[#7c1616]/30 text-white shadow-lg'
                      : 'border-amber-400/20 bg-[#06151c] text-slate-200 hover:border-amber-400/40 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2 text-base font-semibold text-amber-300">
                    <span>★ Modo HD{qualityMode === 'high' ? ' (Ativado)' : ''}</span>
                  </div>
                  <div className="mt-1.5 text-xs text-slate-300">
                    Resolução e sombras máximas para computadores com placa de vídeo dedicada.
                  </div>
                </button>
              </div>
            </div>

            <div className="border-t border-amber-400/20 pt-5">
              <h3 className="text-sm font-semibold text-amber-300">Captura de imagem</h3>
              <button
                type="button"
                onClick={onExportPng}
                className="mt-3 inline-flex items-center gap-2 rounded-xl border border-amber-400/40 bg-[#7c1616] px-4 py-3 text-sm font-semibold text-amber-100 transition-all hover:bg-[#991b1b] shadow-lg"
              >
                <Camera className="h-4 w-4 text-amber-300" />
                Salvar captura PNG da cena atual
              </button>
            </div>
          </div>
        )}

        {/* Tab 3: Blender & .GLB */}
        {tab === 'blender' && (
          <>
            <div className="flex-1 overflow-y-auto px-6 py-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs text-amber-300">
                  /docker/generate_roleta_bpy.py
                </span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/30 bg-[#06151c] px-3 py-1.5 text-xs font-medium text-slate-200 transition-all hover:bg-white/10"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copiar script bpy
                    </>
                  )}
                </button>
              </div>

              <pre className="overflow-x-auto rounded-xl border border-amber-400/25 bg-[#06151c] p-4 font-mono text-xs leading-relaxed text-slate-200 shadow-inner">
                <code>{ROLETA_BPY_SCRIPT}</code>
              </pre>

              <div className="mt-4 rounded-xl border border-amber-400/25 bg-[#06151c] p-4 shadow-md">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <Terminal className="h-4 w-4 text-amber-400" />
                  Executar no Blender local
                </div>
                <pre className="mt-1.5 overflow-x-auto font-mono text-xs text-amber-300">
                  <code>blender --background --python docker/generate_roleta_bpy.py</code>
                </pre>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-amber-400/25 bg-[#06151c] px-6 py-4">
              <span className="text-xs text-slate-300">
                Exporta a roleta, duendes, renas, pinheiros e vila em .glb.
              </span>
              <button
                type="button"
                onClick={onExportGlb}
                disabled={exportingGlb}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#7c1616] to-[#991b1b] border border-amber-400/50 px-5 py-2.5 text-xs font-semibold text-amber-100 transition-all hover:brightness-110 disabled:opacity-60 whitespace-nowrap shrink-0 shadow-lg"
              >
                {exportingGlb ? (
                  <>
                    <Box className="h-3.5 w-3.5 animate-spin" />
                    Exportando…
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    Baixar Roleta (.glb)
                  </>
                )}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
