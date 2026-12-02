import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Home,
  BookOpen,
  Smartphone,
  Cloud,
  Settings,
  Plus,
  Search,
  Sparkles,
  Edit3,
  Trash2,
  Send,
  Phone,
  PhoneOff,
  Image as ImageIcon,
  MessageCircle,
  Heart,
  Eye,
  Upload,
  Download,
  User,
  Users,
  Brain,
  Check,
  X,
  ChevronRight,
  ChevronLeft,
  Camera,
  Bookmark,
  RefreshCw,
  ShieldAlert,
  Database,
  History
} from 'lucide-react';

// ============================================================================
// CONFIGURACIÓN DE API GEMINI (MOTOR NARRATIVO SIN RESTRICCIONES DE ESTILO)
// ============================================================================
const apiKey = "";
const GEMINI_MODEL = "gemini-3-flash-preview";

async function callGeminiAPI({ systemInstruction, prompt, temperature = 0.92 }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;
  const payload = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    systemInstruction: systemInstruction ? { parts: [{ text: systemInstruction }] } : undefined,
    generationConfig: {
      temperature,
      topP: 0.95,
      maxOutputTokens: 2048,
    },
    safetySettings: [
      { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
      { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
      { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
      { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" }
    ]
  };

  let delay = 1000;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text) return text.trim();
      throw new Error("Respuesta vacía del modelo");
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((res) => setTimeout(res, delay));
      delay *= 2;
    }
  }
}

// ============================================================================
// UTILIDADES DE PARSEO DE ROLEPLAY (*acciones*, (pensamientos), diálogo)
// ============================================================================
function parseRoleplaySegments(text) {
  if (!text) return [];
  const regex = /(\*[^*]+\*|\([^)]+\))/g;
  const parts = text.split(regex).filter((p) => p && p.trim().length > 0);
  return parts.map((part) => {
    const trimmed = part.trim();
    if (trimmed.startsWith("*") && trimmed.endsWith("*") && trimmed.length > 2) {
      return { type: "action", content: trimmed.slice(1, -1).trim() };
    }
    if (trimmed.startsWith("(") && trimmed.endsWith(")") && trimmed.length > 2) {
      return { type: "thought", content: trimmed.slice(1, -1).trim() };
    }
    return { type: "speech", content: trimmed };
  });
}

function getGenderMeta(gender) {
  switch (gender) {
    case "Chica":
      return {
        label: "Chica",
        pronouns: "ella / la / femenina",
        badgeBg: "bg-pink-500/20 text-pink-300 border-pink-500/30",
        grammarHint: "Género FEMENINO estrictamente (usa adjetivos y pronombres femeninos: cansada, lista, ella, la)."
      };
    case "Chico":
      return {
        label: "Chico",
        pronouns: "él / lo / masculino",
        badgeBg: "bg-sky-500/20 text-sky-300 border-sky-500/30",
        grammarHint: "Género MASCULINO estrictamente (usa adjetivos y pronombres masculinos: cansado, listo, él, lo)."
      };
    default:
      return {
        label: gender || "No binario / Otro",
        pronouns: "elle / neutre",
        badgeBg: "bg-purple-500/20 text-purple-300 border-purple-500/30",
        grammarHint: `Género ${gender || "neutro"} estrictamente según su ficha.`
      };
  }
}

function generateId(prefix = "id") {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function formatShortDate(iso) {
  if (!iso) return "Hoy";
  const d = new Date(iso);
  return d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" });
}

function formatTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
}

function getFallbackAvatar(name = "?", gender = "Chica") {
  const letter = (name || "?").charAt(0).toUpperCase();
  const bg =
    gender === "Chica"
      ? "%23be185d"
      : gender === "Chico"
      ? "%230369a1"
      : "%236d28d9";
  return `data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200' viewBox='0 0 200 200'><rect width='200' height='200' rx='40' fill='${bg}'/><text x='50%25' y='54%25' dominant-baseline='middle' text-anchor='middle' fill='white' font-family='sans-serif' font-size='84' font-weight='bold'>${letter}</text></svg>`;
}

// ============================================================================
// PERSISTENCIA RETROCOMPATIBLE Y MIGRACIÓN NO DESTRUCTIVA DE DATOS
// ============================================================================
const STORAGE_KEY = "nyxia_rp_studio_v1";
const LEGACY_KEYS = [
  "nyxia_rp_studio_v1",
  "nyxia_rp_studio_v2",
  "nyxia_rp_studio",
  "cuddmi_rp_studio_v1"
];

const INITIAL_STATE = {
  protagonist: null,
  characters: [],
  stories: [],
  phoneData: {
    dms: {},
    groups: [],
    calls: [],
    gallery: [],
    pulsoPosts: []
  },
  cloudConfig: {
    googleClientId: "",
    lastBackupAt: null,
    autoSaveLocal: true
  }
};

// Normaliza y migra cualquier versión previa sin perder historias, mensajes ni personajes
function migrateAndNormalizeState(rawParsed) {
  if (!rawParsed || typeof rawParsed !== "object") return INITIAL_STATE;
  const rawPhone = rawParsed.phoneData || {};
  const migratedStories = Array.isArray(rawParsed.stories)
    ? rawParsed.stories.map((st) => ({
        ...st,
        characterIds: Array.isArray(st.characterIds) ? st.characterIds : [],
        messages: Array.isArray(st.messages) ? st.messages : [],
        memories: Array.isArray(st.memories) ? st.memories : []
      }))
    : [];

  return {
    ...INITIAL_STATE,
    ...rawParsed,
    protagonist: rawParsed.protagonist || null,
    characters: Array.isArray(rawParsed.characters) ? rawParsed.characters : [],
    stories: migratedStories,
    phoneData: {
      dms: rawPhone.dms && typeof rawPhone.dms === "object" ? rawPhone.dms : {},
      groups: Array.isArray(rawPhone.groups)
        ? rawPhone.groups
        : Array.isArray(rawPhone.groupChats)
        ? rawPhone.groupChats
        : [],
      calls: Array.isArray(rawPhone.calls) ? rawPhone.calls : [],
      gallery: Array.isArray(rawPhone.gallery) ? rawPhone.gallery : [],
      pulsoPosts: Array.isArray(rawPhone.pulsoPosts) ? rawPhone.pulsoPosts : []
    },
    cloudConfig: {
      ...INITIAL_STATE.cloudConfig,
      ...(rawParsed.cloudConfig || {})
    }
  };
}

function loadInitialSavedState() {
  try {
    // 1. Buscar primero en la clave principal y claves heredadas
    for (const key of LEGACY_KEYS) {
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && (parsed.protagonist || parsed.characters?.length || parsed.stories?.length)) {
          return migrateAndNormalizeState(parsed);
        }
      }
    }
    // 2. Escaneo de seguridad en todo localStorage por si existe un respaldo con otra clave
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const val = localStorage.getItem(k);
      if (val && val.includes('"stories"') && val.includes('"characters"')) {
        const parsed = JSON.parse(val);
        if (parsed && (parsed.protagonist || parsed.characters?.length || parsed.stories?.length)) {
          return migrateAndNormalizeState(parsed);
        }
      }
    }
    // 3. Si hay clave vacía pero válida, normalizarla
    const fallbackRaw = localStorage.getItem(STORAGE_KEY);
    if (fallbackRaw) {
      return migrateAndNormalizeState(JSON.parse(fallbackRaw));
    }
  } catch (e) {
    console.error("Error leyendo almacenamiento local:", e);
  }
  return INITIAL_STATE;
}

// ============================================================================
// COMPONENTE PRINCIPAL
// ============================================================================
export default function App() {
  const [appData, setAppData] = useState(() => loadInitialSavedState());

  // Auto-guardado continuo en LocalStorage + snapshot de seguridad
  const [saveStatus, setSaveStatus] = useState("Sincronizado");
  useEffect(() => {
    try {
      setSaveStatus("Guardando...");
      const serialized = JSON.stringify(appData);
      localStorage.setItem(STORAGE_KEY, serialized);
      // Mantener copia espejo de emergencia si tiene historias o personajes
      if (appData.stories.length > 0 || appData.characters.length > 0 || appData.protagonist) {
        localStorage.setItem(`${STORAGE_KEY}_mirror`, serialized);
      }
      const t = setTimeout(() => setSaveStatus("Guardado local ✓"), 350);
      return () => clearTimeout(t);
    } catch (e) {
      setSaveStatus("Error de espacio");
    }
  }, [appData]);

  // Navegación y vistas
  const [activeTab, setActiveTab] = useState("home");
  const [authorMode, setAuthorMode] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCharId, setSelectedCharId] = useState(null);
  const [activeStoryId, setActiveStoryId] = useState(null);
  const [historyFilter, setHistoryFilter] = useState("all");

  const [modalState, setModalState] = useState({
    type: null,
    payload: null
  });

  const [toast, setToast] = useState(null);
  const showToast = (msg, type = "info") => {
    setToast({ msg, type, id: Date.now() });
    setTimeout(() => {
      setToast((prev) => (prev && Date.now() - prev.id >= 2900 ? null : prev));
    }, 3100);
  };

  const selectedCharacter = useMemo(() => {
    if (selectedCharId) {
      return appData.characters.find((c) => c.id === selectedCharId) || null;
    }
    return appData.characters[0] || null;
  }, [appData.characters, selectedCharId]);

  const activeStory = useMemo(() => {
    if (activeStoryId) {
      return appData.stories.find((s) => s.id === activeStoryId) || null;
    }
    return appData.stories[0] || null;
  }, [appData.stories, activeStoryId]);

  const filteredCharacters = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return appData.characters;
    return appData.characters.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.handle && c.handle.toLowerCase().includes(q)) ||
        (c.role && c.role.toLowerCase().includes(q))
    );
  }, [appData.characters, searchQuery]);

  const filteredStories = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return appData.stories;
    return appData.stories.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        (s.premise && s.premise.toLowerCase().includes(q))
    );
  }, [appData.stories, searchQuery]);

  const timelineEvents = useMemo(() => {
    const events = [];
    appData.stories.forEach((story) => {
      (story.memories || []).forEach((mem) => {
        events.push({
          id: mem.id,
          type: "Memoria",
          storyId: story.id,
          storyTitle: story.title,
          summary: mem.text,
          participants: story.characterIds || [],
          date: mem.createdAt || story.createdAt
        });
      });
      if (story.messages && story.messages.length > 0) {
        const lastMsg = story.messages[story.messages.length - 1];
        events.push({
          id: `msg_evt_${story.id}`,
          type: "Escena",
          storyId: story.id,
          storyTitle: story.title,
          summary: lastMsg.content.slice(0, 68) + (lastMsg.content.length > 68 ? "..." : ""),
          participants: story.characterIds || [],
          date: lastMsg.timestamp || story.createdAt
        });
      }
    });
    return events
      .filter((e) => {
        if (historyFilter === "memories") return e.type === "Memoria";
        if (historyFilter === "chats") return e.type === "Escena";
        return true;
      })
      .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
  }, [appData.stories, historyFilter]);

  // ============================================================================
  // OPERACIONES CRUD DE LA AUTORA (SIN LÍMITES)
  // ============================================================================
  const saveProtagonist = (protoData) => {
    setAppData((prev) => ({
      ...prev,
      protagonist: {
        id: "protagonist",
        ...protoData,
        updatedAt: new Date().toISOString()
      }
    }));
    setModalState({ type: null, payload: null });
    showToast("Perfil de protagonista guardado.");
  };

  const saveCharacter = (charData) => {
    setAppData((prev) => {
      const exists = prev.characters.some((c) => c.id === charData.id);
      const updated = exists
        ? prev.characters.map((c) => (c.id === charData.id ? { ...c, ...charData } : c))
        : [{ ...charData, id: generateId("char"), createdAt: new Date().toISOString() }, ...prev.characters];
      return { ...prev, characters: updated };
    });
    if (!selectedCharId && charData.id) setSelectedCharId(charData.id);
    setModalState({ type: null, payload: null });
    showToast("Personaje guardado en tu colección.");
  };

  const deleteCharacter = (charId) => {
    setAppData((prev) => ({
      ...prev,
      characters: prev.characters.filter((c) => c.id !== charId),
      stories: prev.stories.map((s) => ({
        ...s,
        characterIds: (s.characterIds || []).filter((id) => id !== charId)
      }))
    }));
    if (selectedCharId === charId) setSelectedCharId(null);
    showToast("Personaje eliminado.");
  };

  const saveStory = (storyData) => {
    let targetId = storyData.id;
    setAppData((prev) => {
      const exists = prev.stories.some((s) => s.id === storyData.id);
      if (exists) {
        return {
          ...prev,
          stories: prev.stories.map((s) => (s.id === storyData.id ? { ...s, ...storyData } : s))
        };
      } else {
        targetId = generateId("story");
        const newStory = {
          ...storyData,
          id: targetId,
          messages: [],
          memories: storyData.initialMemory
            ? [{ id: generateId("mem"), text: storyData.initialMemory, createdAt: new Date().toISOString() }]
            : [],
          createdAt: new Date().toISOString()
        };
        return { ...prev, stories: [newStory, ...prev.stories] };
      }
    });
    setActiveStoryId(targetId);
    setModalState({ type: null, payload: null });
    setActiveTab("stories");
    showToast("Historia lista para rolear.");
  };

  const deleteStory = (storyId) => {
    setAppData((prev) => ({
      ...prev,
      stories: prev.stories.filter((s) => s.id !== storyId)
    }));
    if (activeStoryId === storyId) setActiveStoryId(null);
    showToast("Historia eliminada.");
  };

  return (
    <div className="min-h-screen w-full bg-[#16141a] text-[#f4f3f6] font-sans selection:bg-purple-500/30 selection:text-white flex flex-col md:flex-row overflow-x-hidden">
      {toast && (
        <div className="fixed top-4 right-4 z-50 flex items-center gap-2.5 bg-[#2d2836] border border-white/15 text-white px-4 py-3 rounded-2xl shadow-2xl animate-fade-in">
          <Sparkles className="w-4 h-4 text-purple-300 shrink-0" />
          <span className="text-sm font-medium">{toast.msg}</span>
        </div>
      )}

      {/* BARRA LATERAL IZQUIERDA (PC) */}
      <aside className="hidden md:flex flex-col items-center justify-between w-20 bg-[#1f1c24] border-r border-white/[0.06] py-6 shrink-0 z-20">
        <div className="flex flex-col items-center gap-8">
          <button
            onClick={() => setActiveTab("home")}
            className="w-11 h-11 rounded-2xl bg-white/5 hover:bg-white/10 flex items-center justify-center transition-all group"
            title="Inicio / Estudio"
          >
            <span className="font-black text-xl tracking-tighter italic text-white group-hover:scale-105 transition-transform">
              nx
            </span>
          </button>

          <nav className="flex flex-col items-center gap-4">
            <SidebarIcon
              icon={<Home className="w-5 h-5" />}
              label="Inicio y Colección"
              active={activeTab === "home"}
              onClick={() => setActiveTab("home")}
            />
            <SidebarIcon
              icon={<BookOpen className="w-5 h-5" />}
              label="Historias Multi-Personaje"
              active={activeTab === "stories"}
              badge={appData.stories.length > 0 ? appData.stories.length : null}
              onClick={() => setActiveTab("stories")}
            />
            <SidebarIcon
              icon={<Smartphone className="w-5 h-5" />}
              label="Celular del Protagonista"
              active={activeTab === "phone"}
              onClick={() => setActiveTab("phone")}
            />
            <SidebarIcon
              icon={<Cloud className="w-5 h-5" />}
              label="Nube, Google Drive y Recuperación"
              active={activeTab === "cloud"}
              onClick={() => setActiveTab("cloud")}
            />
            <SidebarIcon
              icon={<Settings className="w-5 h-5" />}
              label="Ajustes de Autora"
              active={activeTab === "settings"}
              onClick={() => setActiveTab("settings")}
            />
          </nav>
        </div>

        <div className="flex flex-col items-center gap-4">
          <button
            onClick={() => setActiveTab("cloud")}
            title={saveStatus}
            className="w-9 h-9 rounded-full bg-[#28242e] hover:bg-[#342f3c] flex items-center justify-center text-gray-400 hover:text-white transition relative"
          >
            <Cloud className="w-4 h-4" />
            <span className="w-2 h-2 rounded-full bg-emerald-400 absolute top-1.5 right-1.5" />
          </button>

          <button
            onClick={() =>
              setModalState({
                type: "protagonist",
                payload: appData.protagonist
              })
            }
            className="relative group"
            title={
              appData.protagonist
                ? `Protagonista: ${appData.protagonist.name} (Editar)`
                : "Crear tu Protagonista"
            }
          >
            <img
              src={
                appData.protagonist?.avatar ||
                getFallbackAvatar(appData.protagonist?.name || "TÚ", appData.protagonist?.gender || "Chica")
              }
              alt="Protagonista"
              className="w-11 h-11 rounded-full object-cover ring-2 ring-white/20 group-hover:ring-white transition"
            />
            <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-white text-[#1f1c24] flex items-center justify-center shadow">
              <Edit3 className="w-2.5 h-2.5" />
            </span>
          </button>
        </div>
      </aside>

      {/* CONTENEDOR PRINCIPAL */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#1f1c24] md:m-3 md:rounded-[32px] border border-white/[0.06] shadow-2xl overflow-hidden pb-20 md:pb-0">
        {/* BARRA SUPERIOR */}
        <header className="px-4 sm:px-7 py-4 sm:py-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.05]">
          <div className="flex items-center gap-3 sm:gap-5">
            <span className="md:hidden font-black text-xl italic tracking-tighter text-white">nx</span>

            <div className="bg-[#28242e] p-1 rounded-full flex items-center border border-white/[0.05]">
              <button
                onClick={() => setAuthorMode(true)}
                className={`px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-all ${
                  authorMode
                    ? "bg-white text-[#1f1c24] shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                Autora
              </button>
              <button
                onClick={() => setAuthorMode(false)}
                className={`px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-all ${
                  !authorMode
                    ? "bg-white text-[#1f1c24] shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                Roleplay
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 flex-1 sm:flex-initial justify-end">
            <div className="relative hidden sm:block w-56 lg:w-72">
              <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar personajes, historias..."
                className="w-full bg-[#28242e] text-sm text-white placeholder-gray-400 pl-10 pr-4 py-2 rounded-full border border-white/[0.05] focus:outline-none focus:border-white/25 transition"
              />
            </div>

            <button
              onClick={() => setModalState({ type: "character", payload: null })}
              className="bg-white hover:bg-gray-100 text-[#1f1c24] font-semibold text-xs sm:text-sm px-4 py-2 rounded-full flex items-center gap-1.5 shadow-lg transition active:scale-95 shrink-0"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Crear Personaje</span>
            </button>
          </div>
        </header>

        {/* ÁREA DINÁMICA */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-7">
          {activeTab === "home" && (
            <DashboardView
              appData={appData}
              filteredCharacters={filteredCharacters}
              filteredStories={filteredStories}
              selectedCharacter={selectedCharacter}
              setSelectedCharId={setSelectedCharId}
              timelineEvents={timelineEvents}
              historyFilter={historyFilter}
              setHistoryFilter={setHistoryFilter}
              authorMode={authorMode}
              onOpenModal={(type, payload = null) => setModalState({ type, payload })}
              onDeleteCharacter={deleteCharacter}
              onOpenStory={(storyId) => {
                setActiveStoryId(storyId);
                setActiveTab("stories");
              }}
              onOpenPhone={() => setActiveTab("phone")}
            />
          )}

          {activeTab === "stories" && (
            <StoriesWorkspace
              appData={appData}
              setAppData={setAppData}
              activeStory={activeStory}
              setActiveStoryId={setActiveStoryId}
              authorMode={authorMode}
              onOpenModal={(type, payload = null) => setModalState({ type, payload })}
              onDeleteStory={deleteStory}
              onOpenPhone={() => setActiveTab("phone")}
              showToast={showToast}
            />
          )}

          {activeTab === "phone" && (
            <ProtagonistPhoneView
              appData={appData}
              setAppData={setAppData}
              activeStory={activeStory}
              setActiveStoryId={setActiveStoryId}
              authorMode={authorMode}
              showToast={showToast}
            />
          )}

          {activeTab === "cloud" && (
            <CloudBackupView
              appData={appData}
              setAppData={setAppData}
              saveStatus={saveStatus}
              showToast={showToast}
            />
          )}

          {activeTab === "settings" && (
            <AuthorSettingsView
              appData={appData}
              setAppData={setAppData}
              onOpenModal={(type, payload = null) => setModalState({ type, payload })}
              showToast={showToast}
            />
          )}
        </main>
      </div>

      {/* BARRA INFERIOR MÓVIL */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 bg-[#1f1c24]/95 backdrop-blur-lg border-t border-white/10 px-3 py-2 flex items-center justify-around z-30">
        <MobileNavBtn
          icon={<Home className="w-5 h-5" />}
          label="Inicio"
          active={activeTab === "home"}
          onClick={() => setActiveTab("home")}
        />
        <MobileNavBtn
          icon={<BookOpen className="w-5 h-5" />}
          label="Historias"
          active={activeTab === "stories"}
          onClick={() => setActiveTab("stories")}
        />
        <MobileNavBtn
          icon={<Smartphone className="w-5 h-5" />}
          label="Celular"
          active={activeTab === "phone"}
          onClick={() => setActiveTab("phone")}
        />
        <MobileNavBtn
          icon={<Cloud className="w-5 h-5" />}
          label="Nube"
          active={activeTab === "cloud"}
          onClick={() => setActiveTab("cloud")}
        />
        <MobileNavBtn
          icon={<User className="w-5 h-5" />}
          label="Tú"
          active={activeTab === "settings"}
          onClick={() => setActiveTab("settings")}
        />
      </nav>

      {/* MODALES */}
      {modalState.type === "protagonist" && (
        <ProtagonistModal
          initialData={modalState.payload}
          onClose={() => setModalState({ type: null, payload: null })}
          onSave={saveProtagonist}
        />
      )}

      {modalState.type === "character" && (
        <CharacterModal
          initialData={modalState.payload}
          onClose={() => setModalState({ type: null, payload: null })}
          onSave={saveCharacter}
        />
      )}

      {modalState.type === "story" && (
        <StoryModal
          initialData={modalState.payload}
          characters={appData.characters}
          onClose={() => setModalState({ type: null, payload: null })}
          onSave={saveStory}
        />
      )}
    </div>
  );
}

// ============================================================================
// SUBCOMPONENTES DE NAVEGACIÓN
// ============================================================================
function SidebarIcon({ icon, label, active, onClick, badge }) {
  return (
    <button
      onClick={onClick}
      title={label}
      className={`relative w-11 h-11 rounded-2xl flex items-center justify-center transition-all ${
        active
          ? "bg-white text-[#1f1c24] shadow-lg scale-105"
          : "text-gray-400 hover:text-white hover:bg-[#28242e]"
      }`}
    >
      {icon}
      {badge && (
        <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-purple-500 text-white text-[10px] font-bold flex items-center justify-center">
          {badge}
        </span>
      )}
    </button>
  );
}

function MobileNavBtn({ icon, label, active, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`flex flex-col items-center gap-1 px-3 py-1 rounded-xl transition ${
        active ? "text-white bg-white/10" : "text-gray-400"
      }`}
    >
      {icon}
      <span className="text-[10px] font-medium">{label}</span>
    </button>
  );
}

// ============================================================================
// VISTA 1: DASHBOARD PRINCIPAL
// ============================================================================
function DashboardView({
  appData,
  filteredCharacters,
  filteredStories,
  selectedCharacter,
  setSelectedCharId,
  timelineEvents,
  historyFilter,
  setHistoryFilter,
  authorMode,
  onOpenModal,
  onDeleteCharacter,
  onOpenStory,
  onOpenPhone
}) {
  const isCompletelyEmpty =
    !appData.protagonist && appData.characters.length === 0 && appData.stories.length === 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 flex flex-col gap-6">
        {!appData.protagonist && (
          <div className="bg-gradient-to-r from-[#2c2538] to-[#28242e] border border-purple-400/20 rounded-[26px] p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <span className="text-xs uppercase tracking-wider font-bold text-purple-300">
                Paso 1 • Tu Identidad
              </span>
              <h2 className="text-lg font-bold text-white mt-0.5">
                Todo empieza desde cero: crea tu Protagonista
              </h2>
              <p className="text-xs text-gray-300 mt-1">
                Define tu nombre, género (chica/chico) y apariencia para que los personajes te reconozcan y manejen tu celular.
              </p>
            </div>
            <button
              onClick={() => onOpenModal("protagonist", null)}
              className="bg-white text-[#1f1c24] hover:bg-gray-100 font-semibold text-xs px-4 py-2.5 rounded-full shrink-0 transition shadow"
            >
              Crear Protagonista
            </button>
          </div>
        )}

        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold text-white tracking-tight">
              Personajes Recientes
            </h2>
            <div className="flex items-center gap-2">
              <button
                onClick={() => onOpenModal("story", null)}
                className="text-xs font-semibold bg-[#28242e] hover:bg-[#322d3a] text-purple-200 px-3.5 py-1.5 rounded-full border border-white/10 transition flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Nueva Historia
              </button>
            </div>
          </div>

          {filteredCharacters.length === 0 ? (
            <div className="bg-[#28242e] border border-dashed border-white/15 rounded-[28px] p-8 text-center flex flex-col items-center justify-center">
              <div className="w-14 h-14 rounded-2xl bg-white/5 flex items-center justify-center mb-3 text-purple-300">
                <Users className="w-7 h-7" />
              </div>
              <h3 className="text-base font-bold text-white">
                Aún no hay ningún personaje creado
              </h3>
              <p className="text-xs text-gray-400 max-w-md mt-1 mb-4">
                No hay bots prefabricados. Diseña cada personaje desde cero con su género, personalidad, secretos y reglas de roleo.
              </p>
              <button
                onClick={() => onOpenModal("character", null)}
                className="bg-white text-[#1f1c24] font-semibold text-xs px-5 py-2.5 rounded-full hover:bg-gray-100 transition"
              >
                + Crear Primer Personaje
              </button>
            </div>
          ) : (
            <div className="flex gap-4 overflow-x-auto pb-2 pt-1 snap-x scrollbar-thin">
              {filteredCharacters.map((char) => {
                const isSelected = selectedCharacter?.id === char.id;
                const gMeta = getGenderMeta(char.gender);
                return (
                  <div
                    key={char.id}
                    onClick={() => setSelectedCharId(char.id)}
                    className={`snap-start shrink-0 w-44 sm:w-48 h-64 rounded-[28px] relative overflow-hidden cursor-pointer transition-all duration-300 group border ${
                      isSelected
                        ? "ring-2 ring-white scale-[1.02] border-white/30 shadow-2xl"
                        : "border-white/10 opacity-90 hover:opacity-100 hover:-translate-y-1"
                    }`}
                  >
                    <img
                      src={char.avatar || getFallbackAvatar(char.name, char.gender)}
                      alt={char.name}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#16141a] via-[#16141a]/25 to-black/30" />

                    <div className="absolute top-3 inset-x-3 flex items-center justify-between">
                      <span
                        className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border backdrop-blur-md ${gMeta.badgeBg}`}
                      >
                        {gMeta.label}
                      </span>
                      {authorMode && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenModal("character", char);
                          }}
                          className="w-7 h-7 rounded-full bg-black/50 backdrop-blur-md text-white hover:bg-white hover:text-[#1f1c24] flex items-center justify-center transition"
                          title="Editar personaje"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="absolute bottom-3 inset-x-3">
                      <p className="font-bold text-sm text-white truncate">{char.name}</p>
                      <p className="text-[11px] text-gray-300 truncate mb-2">
                        {char.handle || `@${char.name.toLowerCase().replace(/\s+/g, "_")}`}
                      </p>
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="bg-black/60 backdrop-blur-md text-white text-[10px] font-semibold px-2.5 py-1 rounded-full truncate">
                          {char.role || "Personaje"}
                        </span>
                        <span className="w-7 h-7 rounded-full bg-white text-[#1f1c24] flex items-center justify-center shrink-0">
                          <Bookmark className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {filteredStories.length > 0 && (
          <section>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-white">Tus Historias Activas</h3>
              <button
                onClick={() => onOpenModal("story", null)}
                className="text-xs text-purple-300 hover:text-white transition"
              >
                + Añadir historia
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredStories.map((story) => (
                <div
                  key={story.id}
                  onClick={() => onOpenStory(story.id)}
                  className="bg-[#28242e] hover:bg-[#2f2a36] border border-white/[0.06] rounded-[24px] p-4 cursor-pointer transition group flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-purple-400" />
                      <h4 className="font-bold text-sm text-white truncate">{story.title}</h4>
                    </div>
                    <p className="text-xs text-gray-400 truncate mt-1">
                      {story.premise || "Sin premisa fija — escenario libre"}
                    </p>
                    <div className="flex items-center gap-1.5 mt-2.5">
                      {(story.characterIds || []).slice(0, 4).map((cid) => {
                        const c = appData.characters.find((x) => x.id === cid);
                        if (!c) return null;
                        return (
                          <img
                            key={cid}
                            src={c.avatar || getFallbackAvatar(c.name, c.gender)}
                            alt={c.name}
                            title={c.name}
                            className="w-6 h-6 rounded-full object-cover ring-1 ring-white/20"
                          />
                        );
                      })}
                      <span className="text-[11px] text-gray-400 ml-1">
                        {(story.characterIds || []).length} personajes • {(story.messages || []).length} turnos
                      </span>
                    </div>
                  </div>
                  <div className="w-9 h-9 rounded-full bg-white/5 group-hover:bg-white group-hover:text-[#1f1c24] flex items-center justify-center transition shrink-0">
                    <ChevronRight className="w-4 h-4" />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="bg-[#28242e] rounded-[28px] p-5 border border-white/[0.05]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 className="text-lg font-bold text-white">Historial & Memorias</h2>
            <div className="flex items-center gap-3 text-xs">
              <button
                onClick={() => setHistoryFilter("all")}
                className={historyFilter === "all" ? "text-white font-semibold" : "text-gray-400 hover:text-white"}
              >
                Todo
              </button>
              <button
                onClick={() => setHistoryFilter("memories")}
                className={historyFilter === "memories" ? "text-white font-semibold" : "text-gray-400 hover:text-white"}
              >
                Memorias
              </button>
              <button
                onClick={() => setHistoryFilter("chats")}
                className={historyFilter === "chats" ? "text-white font-semibold" : "text-gray-400 hover:text-white"}
              >
                Escenas
              </button>
            </div>
          </div>

          {timelineEvents.length === 0 ? (
            <div className="py-8 text-center text-xs text-gray-400">
              {isCompletelyEmpty
                ? "Aquí aparecerán tus recuerdos clave, giros de trama y eventos de tus historias."
                : "Aún no hay recuerdos registrados. Empieza una historia para que los bots guarden memoria."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="text-[11px] text-gray-400 border-b border-white/[0.06]">
                    <th className="pb-2.5 font-medium">Tipo</th>
                    <th className="pb-2.5 font-medium">Elenco</th>
                    <th className="pb-2.5 font-medium">Historia</th>
                    <th className="pb-2.5 font-medium">Detalle</th>
                    <th className="pb-2.5 font-medium text-right">Fecha</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04] text-xs">
                  {timelineEvents.slice(0, 6).map((evt) => (
                    <tr
                      key={evt.id}
                      onClick={() => onOpenStory(evt.storyId)}
                      className="hover:bg-white/[0.03] cursor-pointer transition"
                    >
                      <td className="py-3 font-medium text-white whitespace-nowrap pr-3">
                        {evt.type}
                      </td>
                      <td className="py-3 pr-3">
                        <div className="flex -space-x-1.5">
                          {evt.participants.slice(0, 3).map((pid) => {
                            const ch = appData.characters.find((c) => c.id === pid);
                            if (!ch) return null;
                            return (
                              <img
                                key={pid}
                                src={ch.avatar || getFallbackAvatar(ch.name, ch.gender)}
                                alt={ch.name}
                                className="w-6 h-6 rounded-full object-cover ring-2 ring-[#28242e]"
                              />
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-3 text-gray-300 pr-3 whitespace-nowrap">
                        {evt.storyTitle}
                      </td>
                      <td className="py-3 text-gray-400 max-w-[180px] truncate pr-3">
                        {evt.summary}
                      </td>
                      <td className="py-3 text-gray-400 text-right whitespace-nowrap">
                        {formatShortDate(evt.date)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* COLUMNA DERECHA: TARJETA SHOWCASE */}
      <div className="lg:col-span-5">
        {selectedCharacter ? (
          <div className="bg-[#28242e] rounded-[34px] p-3 border border-white/[0.07] shadow-2xl">
            <div className="relative h-[460px] sm:h-[510px] rounded-[28px] overflow-hidden">
              <img
                src={selectedCharacter.avatar || getFallbackAvatar(selectedCharacter.name, selectedCharacter.gender)}
                alt={selectedCharacter.name}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#16141a] via-transparent to-black/45" />

              <div className="absolute top-4 inset-x-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 bg-black/35 backdrop-blur-md pr-3.5 pl-1.5 py-1.5 rounded-full border border-white/10">
                  <img
                    src={selectedCharacter.avatar || getFallbackAvatar(selectedCharacter.name, selectedCharacter.gender)}
                    alt={selectedCharacter.name}
                    className="w-9 h-9 rounded-full object-cover"
                  />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-white">{selectedCharacter.name}</span>
                      <span className="w-3.5 h-3.5 rounded-full bg-white text-[#1f1c24] flex items-center justify-center text-[9px] font-black">
                        ✓
                      </span>
                    </div>
                    <p className="text-[10px] text-gray-300">
                      {selectedCharacter.handle || `@${selectedCharacter.name.toLowerCase().replace(/\s+/g, "_")}`}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    onClick={() => onOpenModal("character", selectedCharacter)}
                    title="Modificar ficha del personaje"
                    className="w-10 h-10 rounded-full bg-black/40 hover:bg-white text-white hover:text-[#1f1c24] backdrop-blur-md flex items-center justify-center transition border border-white/15"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={onOpenPhone}
                    title="Abrir celular"
                    className="w-10 h-10 rounded-full bg-black/40 hover:bg-white text-white hover:text-[#1f1c24] backdrop-blur-md flex items-center justify-center transition border border-white/15"
                  >
                    <Smartphone className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="absolute bottom-4 inset-x-4">
                <div className="mb-3">
                  <span className="inline-block text-[11px] font-semibold px-3 py-1 rounded-full bg-white/15 backdrop-blur-md text-white mb-1.5">
                    {selectedCharacter.gender} • {selectedCharacter.role || "Personaje Original"}
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                    {selectedCharacter.name}
                  </h2>
                  <p className="text-xs text-gray-300 line-clamp-2 mt-1">
                    {selectedCharacter.personality || selectedCharacter.lore}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => onOpenModal("story", { preselectedCharId: selectedCharacter.id })}
                    className="flex-1 bg-white/95 hover:bg-white text-[#1f1c24] font-bold text-xs py-3 px-4 rounded-full flex items-center justify-center gap-2 shadow-lg transition"
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>Iniciar Historia</span>
                  </button>
                  <button
                    onClick={onOpenPhone}
                    className="bg-black/55 hover:bg-black/75 backdrop-blur-md text-white font-semibold text-xs py-3 px-4 rounded-full border border-white/15 flex items-center gap-1.5 transition"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Celular</span>
                  </button>
                  {authorMode && (
                    <button
                      onClick={() => onDeleteCharacter(selectedCharacter.id)}
                      title="Eliminar personaje"
                      className="w-11 h-11 rounded-full bg-red-500/20 hover:bg-red-500 text-red-200 hover:text-white backdrop-blur-md flex items-center justify-center transition shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-[#28242e] rounded-[34px] p-7 border border-white/[0.06] h-[480px] flex flex-col items-center justify-center text-center">
            <div className="w-20 h-20 rounded-[28px] bg-[#1f1c24] border border-white/10 flex items-center justify-center mb-5 text-purple-300 shadow-inner">
              <Sparkles className="w-9 h-9" />
            </div>
            <h3 className="text-xl font-bold text-white">Tu Lienzo en Blanco</h3>
            <p className="text-xs text-gray-400 max-w-xs mt-2 leading-relaxed">
              Crea tus propios personajes desde cero, arma historias con varios personajes a la vez y vive cada trama desde el celular de tu protagonista.
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5 mt-6 w-full max-w-xs">
              <button
                onClick={() => onOpenModal("protagonist", null)}
                className="flex-1 bg-[#1f1c24] hover:bg-black/40 text-white border border-white/15 text-xs font-semibold py-3 px-4 rounded-full transition"
              >
                1. Tu Protagonista
              </button>
              <button
                onClick={() => onOpenModal("character", null)}
                className="flex-1 bg-white hover:bg-gray-100 text-[#1f1c24] text-xs font-bold py-3 px-4 rounded-full transition"
              >
                2. Crear Personaje
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// VISTA 2: HISTORIAS MULTI-PERSONAJE (ROLEPLAY INMERSIVO SIN ESCENARIOS FIJOS)
// ============================================================================
function StoriesWorkspace({
  appData,
  setAppData,
  activeStory,
  setActiveStoryId,
  authorMode,
  onOpenModal,
  onDeleteStory,
  onOpenPhone,
  showToast
}) {
  const [inputText, setInputText] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [showMemoryDrawer, setShowMemoryDrawer] = useState(false);
  const [newMemoryText, setNewMemoryText] = useState("");
  const [editingMsgId, setEditingMsgId] = useState(null);
  const [editingMsgContent, setEditingMsgContent] = useState("");
  const [selectedSpeakerId, setSelectedSpeakerId] = useState("auto");
  const chatEndRef = useRef(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeStory?.messages?.length, isGenerating]);

  const storyCharacters = useMemo(() => {
    if (!activeStory) return [];
    return (activeStory.characterIds || [])
      .map((id) => appData.characters.find((c) => c.id === id))
      .filter(Boolean);
  }, [activeStory, appData.characters]);

  const handleSendTurn = async (customPromptOverride = null) => {
    if (!activeStory) return;
    const textToSend = customPromptOverride !== null ? customPromptOverride : inputText.trim();
    if (!textToSend && customPromptOverride === null) return;

    const protag = appData.protagonist || {
      name: "Protagonista",
      gender: "Chica",
      personality: "Protagonista de la historia"
    };

    let updatedMessages = [...(activeStory.messages || [])];

    if (textToSend) {
      const userMsg = {
        id: generateId("msg"),
        senderId: "protagonist",
        senderName: protag.name,
        content: textToSend,
        timestamp: new Date().toISOString()
      };
      updatedMessages.push(userMsg);
      setAppData((prev) => ({
        ...prev,
        stories: prev.stories.map((s) =>
          s.id === activeStory.id ? { ...s, messages: updatedMessages } : s
        )
      }));
      if (customPromptOverride === null) setInputText("");
    }

    if (storyCharacters.length === 0) {
      showToast("Agrega al menos un personaje a esta historia para que respondan.");
      return;
    }

    setIsGenerating(true);
    try {
      const protagGenderInfo = getGenderMeta(protag.gender);
      const rosterDescription = storyCharacters
        .map((c) => {
          const g = getGenderMeta(c.gender);
          return `- NOMBRE: ${c.name} | GÉNERO: ${g.label} (${g.grammarHint}) | ROL: ${c.role || "N/A"} | PERSONALIDAD Y REGLAS: ${c.personality || ""} | LORE/SECRETOS: ${c.lore || ""}`;
        })
        .join("\n");

      const memoriesBlock =
        (activeStory.memories || []).length > 0
          ? activeStory.memories.map((m, i) => `${i + 1}. ${m.text}`).join("\n")
          : "Ningún recuerdo fijado todavía.";

      const recentHistory = updatedMessages
        .slice(-22)
        .map((m) => {
          const speaker =
            m.senderId === "protagonist"
              ? `${protag.name} (Protagonista - ${protagGenderInfo.label})`
              : m.senderName;
          return `[${speaker}]: ${m.content}`;
        })
        .join("\n\n");

      const targetInstruction =
        selectedSpeakerId !== "auto"
          ? `En este turno debe intervenir principalmente: ${
              storyCharacters.find((c) => c.id === selectedSpeakerId)?.name || "el elenco"
            }.`
          : `Haz intervenir a uno o varios personajes de la escena según tenga sentido dramático natural en este momento.`;

      const systemInstruction = `Eres un motor de roleplay literario e inmersivo de altísima calidad en español.
REGLAS ABSOLUTAS E INQUEBRANTABLES:
1. SIN ACTITUD DE ROBOT NI ASISTENTE: Jamás rompas personaje, jamás des sermones morales, jamás digas "como IA" ni resumas el turno. Escribe ficción viva, humana, cruda, emocional y orgánica.
2. COHERENCIA ENTRE HABLA, ACCIÓN Y PENSAMIENTOS:
   - Lo que el usuario escribe entre *asteriscos* son acciones físicas visibles o narración de escenario.
   - Lo que el usuario escribe entre (paréntesis) son PENSAMIENTOS INTERNOS PRIVADOS de ${protag.name}. Los personajes NO pueden escuchar los pensamientos entre paréntesis; solo reaccionan a sus gestos externos, silencios o palabras habladas.
   - Lo que está fuera de paréntesis y asteriscos es diálogo hablado en voz alta.
3. DISTINCIÓN ESTRICTA DE GÉNEROS:
   - Protagonista: ${protag.name} es ${protagGenderInfo.label}. ${protagGenderInfo.grammarHint}
   - Cada personaje debe respetar su propio género gramatical y el de los demás al hablar y narrar.
4. ESCENARIO DINÁMICO: No impongas escenarios prefabricados; sigue exactamente el lugar, atmósfera y rumbo que la autora/protagonista va marcando en sus mensajes.
5. FORMATO DE RESPUESTA MULTI-PERSONAJE:
   Si responde un personaje, escribe su nombre exacto seguido de dos puntos al inicio de su intervención, por ejemplo:
   ${storyCharacters[0].name}: *acción* diálogo (pensamiento si aplica)
   Si intervienen dos personajes en la misma escena, sepáralos en bloques con "NombreExacto:" al inicio de cada bloque. Usa *asteriscos* para acciones y (paréntesis) para pensamientos internos del personaje.`;

      const prompt = `HISTORIA: "${activeStory.title}"
PREMISA Y TONO DE LA AUTORA: ${activeStory.premise || "Historia libre dirigida por la protagonista."}

MEMORIAS CLAVE QUE LOS PERSONAJES DEBEN RECORDAR AL PIE DE LA LETRA:
${memoriesBlock}

ELENCO DE PERSONAJES EN ESTA HISTORIA:
${rosterDescription}

PROTAGONISTA (USUARIO):
Nombre: ${protag.name} (${protagGenderInfo.label})
Descripción/Personalidad: ${protag.personality || "Sin descripción adicional."}

HISTORIAL RECIENTE DE LA ESCENA:
${recentHistory || "(La escena acaba de comenzar. El personaje inicia según la premisa de la historia.)"}

INSTRUCCIÓN DE TURNO:
${targetInstruction}
Continúa la escena de forma natural, intensa y totalmente fiel a cada personaje.`;

      const rawReply = await callGeminiAPI({ systemInstruction, prompt });
      const newBotMessages = parseMultiCharacterReply(rawReply, storyCharacters);

      setAppData((prev) => ({
        ...prev,
        stories: prev.stories.map((s) =>
          s.id === activeStory.id
            ? { ...s, messages: [...updatedMessages, ...newBotMessages] }
            : s
        )
      }));
    } catch (err) {
      showToast("No se pudo conectar con el motor narrativo. Intenta de nuevo.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAutoSummarizeMemory = async () => {
    if (!activeStory || (activeStory.messages || []).length === 0) return;
    setIsGenerating(true);
    try {
      const transcript = activeStory.messages
        .slice(-15)
        .map((m) => `${m.senderName}: ${m.content}`)
        .join("\n");
      const summary = await callGeminiAPI({
        systemInstruction:
          "Extrae en una sola oración clara y directa (máximo 25 palabras) el hecho o recuerdo más importante ocurrido en esta escena para guardarlo en la memoria permanente de los personajes.",
        prompt: transcript,
        temperature: 0.4
      });
      if (summary) {
        addMemoryToStory(summary.replace(/^["'-]+|["'-]+$/g, ""));
        showToast("Nuevo recuerdo guardado en la memoria de la historia.");
      }
    } catch (e) {
      showToast("Error al sintetizar recuerdo.");
    } finally {
      setIsGenerating(false);
    }
  };

  const addMemoryToStory = (text) => {
    if (!text.trim() || !activeStory) return;
    const mem = {
      id: generateId("mem"),
      text: text.trim(),
      createdAt: new Date().toISOString()
    };
    setAppData((prev) => ({
      ...prev,
      stories: prev.stories.map((s) =>
        s.id === activeStory.id ? { ...s, memories: [mem, ...(s.memories || [])] } : s
      )
    }));
    setNewMemoryText("");
  };

  const deleteMemory = (memId) => {
    setAppData((prev) => ({
      ...prev,
      stories: prev.stories.map((s) =>
        s.id === activeStory.id
          ? { ...s, memories: (s.memories || []).filter((m) => m.id !== memId) }
          : s
      )
    }));
  };

  const saveEditedMessage = (msgId) => {
    setAppData((prev) => ({
      ...prev,
      stories: prev.stories.map((s) =>
        s.id === activeStory.id
          ? {
              ...s,
              messages: (s.messages || []).map((m) =>
                m.id === msgId ? { ...m, content: editingMsgContent } : m
              )
            }
          : s
      )
    }));
    setEditingMsgId(null);
    showToast("Mensaje editado por la autora.");
  };

  const deleteMessage = (msgId) => {
    setAppData((prev) => ({
      ...prev,
      stories: prev.stories.map((s) =>
        s.id === activeStory.id
          ? { ...s, messages: (s.messages || []).filter((m) => m.id !== msgId) }
          : s
      )
    }));
    showToast("Mensaje borrado.");
  };

  const wrapSelectionOrInsert = (prefix, suffix) => {
    setInputText((prev) => `${prev}${prev && !prev.endsWith(" ") ? " " : ""}${prefix}${suffix}`);
  };

  if (appData.stories.length === 0) {
    return (
      <div className="h-full min-h-[460px] flex flex-col items-center justify-center text-center bg-[#28242e] rounded-[30px] p-8 border border-white/[0.05]">
        <div className="w-16 h-16 rounded-2xl bg-purple-500/15 text-purple-300 flex items-center justify-center mb-4">
          <BookOpen className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-white">Apartado de Historias</h2>
        <p className="text-xs text-gray-400 max-w-md mt-2 mb-6 leading-relaxed">
          Aquí puedes crear una historia, agregar varios personajes al mismo tiempo y escribir el escenario tú misma mientras roleas.
        </p>
        <button
          onClick={() => onOpenModal("story", null)}
          className="bg-white text-[#1f1c24] font-bold text-xs px-6 py-3 rounded-full shadow-lg hover:bg-gray-100 transition"
        >
          + Crear Primera Historia
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 h-[calc(100vh-165px)] min-h-[540px]">
      <div className="lg:col-span-3 bg-[#28242e] rounded-[28px] p-4 border border-white/[0.05] flex flex-col gap-3 overflow-y-auto">
        <div className="flex items-center justify-between px-1">
          <h3 className="font-bold text-sm text-white">Historias ({appData.stories.length})</h3>
          <button
            onClick={() => onOpenModal("story", null)}
            className="w-7 h-7 rounded-full bg-white text-[#1f1c24] flex items-center justify-center hover:scale-105 transition"
            title="Nueva Historia"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <div className="flex lg:flex-col gap-2 overflow-x-auto lg:overflow-x-visible pb-1">
          {appData.stories.map((st) => {
            const active = st.id === activeStory?.id;
            return (
              <div
                key={st.id}
                onClick={() => setActiveStoryId(st.id)}
                className={`shrink-0 w-56 lg:w-full p-3.5 rounded-2xl cursor-pointer transition border ${
                  active
                    ? "bg-white text-[#1f1c24] border-white shadow-lg"
                    : "bg-[#1f1c24] text-white border-white/5 hover:border-white/15"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold text-xs truncate">{st.title}</p>
                  {authorMode && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenModal("story", st);
                      }}
                      className={`p-1 rounded-lg ${
                        active ? "hover:bg-black/10 text-[#1f1c24]" : "hover:bg-white/10 text-gray-400"
                      }`}
                    >
                      <Edit3 className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <p
                  className={`text-[11px] truncate mt-1 ${
                    active ? "text-gray-600" : "text-gray-400"
                  }`}
                >
                  {(st.characterIds || []).length} personajes • {(st.messages || []).length} turnos
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {activeStory && (
        <div className="lg:col-span-9 bg-[#28242e] rounded-[28px] border border-white/[0.06] flex flex-col overflow-hidden relative">
          <div className="px-4 sm:px-6 py-3.5 bg-[#231f29] border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex -space-x-2 shrink-0">
                {storyCharacters.map((c) => (
                  <img
                    key={c.id}
                    src={c.avatar || getFallbackAvatar(c.name, c.gender)}
                    alt={c.name}
                    title={`${c.name} (${c.gender})`}
                    className="w-9 h-9 rounded-full object-cover ring-2 ring-[#231f29]"
                  />
                ))}
              </div>
              <div className="min-w-0">
                <h2 className="font-bold text-sm sm:text-base text-white truncate">
                  {activeStory.title}
                </h2>
                <p className="text-[11px] text-gray-400 truncate">
                  Elenco: {storyCharacters.map((c) => c.name).join(", ") || "Sin personajes aún"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowMemoryDrawer(!showMemoryDrawer)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 border transition ${
                  showMemoryDrawer
                    ? "bg-purple-500 text-white border-purple-400"
                    : "bg-[#1f1c24] text-purple-200 border-white/10 hover:border-purple-400/40"
                }`}
              >
                <Brain className="w-3.5 h-3.5" />
                <span>Memoria ({(activeStory.memories || []).length})</span>
              </button>

              <button
                onClick={onOpenPhone}
                className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[#1f1c24] hover:bg-white hover:text-[#1f1c24] text-white border border-white/10 flex items-center gap-1.5 transition"
                title="Abrir celular en esta historia"
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Celular</span>
              </button>

              {authorMode && (
                <>
                  <button
                    onClick={() => onOpenModal("story", activeStory)}
                    className="p-2 rounded-full bg-[#1f1c24] hover:bg-white/10 text-gray-300 transition"
                    title="Editar historia o agregar personajes"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => onDeleteStory(activeStory.id)}
                    className="p-2 rounded-full bg-[#1f1c24] hover:bg-red-500/20 text-red-300 transition"
                    title="Eliminar historia"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          {showMemoryDrawer && (
            <div className="bg-[#1b1820] border-b border-purple-500/20 p-4 animate-fade-in">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-2">
                  <Brain className="w-4 h-4 text-purple-300" />
                  <span className="text-xs font-bold text-white">
                    Banco de Memoria (Los bots recuerdan esto al pie de la letra)
                  </span>
                </div>
                <button
                  onClick={handleAutoSummarizeMemory}
                  disabled={isGenerating}
                  className="text-[11px] bg-purple-500/20 hover:bg-purple-500/30 text-purple-200 px-3 py-1 rounded-full border border-purple-400/30 transition"
                >
                  ✨ Extraer recuerdo de la escena actual
                </button>
              </div>

              <div className="flex gap-2 mb-3">
                <input
                  type="text"
                  value={newMemoryText}
                  onChange={(e) => setNewMemoryText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && addMemoryToStory(newMemoryText)}
                  placeholder="Ej: Mateo aún no sabe que Sofía escondió la llave en su mochila..."
                  className="flex-1 bg-[#28242e] text-xs text-white px-3.5 py-2 rounded-full border border-white/10 focus:outline-none focus:border-purple-400"
                />
                <button
                  onClick={() => addMemoryToStory(newMemoryText)}
                  className="bg-white text-[#1f1c24] text-xs font-bold px-4 py-2 rounded-full"
                >
                  Fijar
                </button>
              </div>

              <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto">
                {(activeStory.memories || []).map((m) => (
                  <div
                    key={m.id}
                    className="bg-[#28242e] border border-white/10 rounded-xl px-3 py-1.5 text-xs text-gray-200 flex items-center gap-2"
                  >
                    <span>{m.text}</span>
                    <button
                      onClick={() => deleteMemory(m.id)}
                      className="text-gray-400 hover:text-red-400"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
            {activeStory.premise && (
              <div className="bg-[#1f1c24]/80 border border-white/[0.06] rounded-2xl p-3.5 text-xs text-gray-300">
                <span className="text-[10px] font-bold uppercase tracking-wider text-purple-300 block mb-1">
                  Premisa de la Historia
                </span>
                {activeStory.premise}
              </div>
            )}

            {(activeStory.messages || []).length === 0 && (
              <div className="text-center py-10">
                <p className="text-xs text-gray-400 max-w-md mx-auto mb-4">
                  No hay escenario predefinido. Escribe tú misma dónde están y qué ocurre usando{" "}
                  <span className="text-purple-300 font-semibold">*asteriscos para acciones*</span>,{" "}
                  <span className="text-amber-200/90 font-semibold">(paréntesis para pensamientos)</span> y texto normal para hablar.
                </p>
                <button
                  onClick={() =>
                    handleSendTurn(
                      "*La escena comienza según la premisa de la historia.*"
                    )
                  }
                  className="bg-white/10 hover:bg-white/15 text-white text-xs font-semibold px-4 py-2 rounded-full border border-white/10 transition"
                >
                  Pedir a los personajes que abran la escena
                </button>
              </div>
            )}

            {(activeStory.messages || []).map((msg) => {
              const isProtag = msg.senderId === "protagonist";
              const charObj = !isProtag
                ? appData.characters.find((c) => c.id === msg.senderId)
                : null;
              const avatar = isProtag
                ? appData.protagonist?.avatar ||
                  getFallbackAvatar(
                    appData.protagonist?.name || "TÚ",
                    appData.protagonist?.gender || "Chica"
                  )
                : charObj?.avatar || getFallbackAvatar(msg.senderName, charObj?.gender);

              const segments = parseRoleplaySegments(msg.content);

              return (
                <div
                  key={msg.id}
                  className={`flex gap-3 group ${isProtag ? "flex-row-reverse" : "flex-row"}`}
                >
                  <img
                    src={avatar}
                    alt={msg.senderName}
                    className="w-9 h-9 rounded-full object-cover shrink-0 mt-1 ring-1 ring-white/15"
                  />

                  <div
                    className={`max-w-[84%] sm:max-w-[75%] flex flex-col ${
                      isProtag ? "items-end" : "items-start"
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1 px-1">
                      <span className="text-xs font-bold text-gray-200">
                        {isProtag ? appData.protagonist?.name || msg.senderName : msg.senderName}
                      </span>
                      {charObj && (
                        <span className="text-[10px] text-gray-400">({charObj.gender})</span>
                      )}
                      <span className="text-[10px] text-gray-500">{formatTime(msg.timestamp)}</span>

                      <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 transition">
                        <button
                          onClick={() => {
                            setEditingMsgId(msg.id);
                            setEditingMsgContent(msg.content);
                          }}
                          className="text-gray-400 hover:text-white p-0.5"
                          title="Editar mensaje"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => deleteMessage(msg.id)}
                          className="text-gray-400 hover:text-red-400 p-0.5"
                          title="Borrar mensaje"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {editingMsgId === msg.id ? (
                      <div className="w-full bg-[#1f1c24] border border-purple-400/50 rounded-2xl p-3 space-y-2">
                        <textarea
                          value={editingMsgContent}
                          onChange={(e) => setEditingMsgContent(e.target.value)}
                          rows={3}
                          className="w-full bg-transparent text-xs text-white focus:outline-none resize-none"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => setEditingMsgId(null)}
                            className="text-xs text-gray-400 px-2.5 py-1"
                          >
                            Cancelar
                          </button>
                          <button
                            onClick={() => saveEditedMessage(msg.id)}
                            className="text-xs bg-white text-[#1f1c24] font-bold px-3 py-1 rounded-full"
                          >
                            Guardar cambio
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        className={`rounded-[22px] px-4 py-3 text-xs sm:text-sm leading-relaxed space-y-1.5 shadow-md ${
                          isProtag
                            ? "bg-[#352e42] text-white rounded-tr-sm border border-purple-300/15"
                            : "bg-[#1f1c24] text-gray-100 rounded-tl-sm border border-white/[0.06]"
                        }`}
                      >
                        {segments.map((seg, idx) => {
                          if (seg.type === "action") {
                            return (
                              <p key={idx} className="italic text-purple-200/85">
                                *{seg.content}*
                              </p>
                            );
                          }
                          if (seg.type === "thought") {
                            return (
                              <div
                                key={idx}
                                className="bg-amber-500/10 border-l-2 border-amber-300/60 px-2.5 py-1 rounded-r-lg text-amber-100/90 text-xs flex items-center gap-1.5"
                              >
                                <span className="text-[10px] uppercase tracking-wider font-bold text-amber-300/80">
                                  Pensamiento:
                                </span>
                                <span>({seg.content})</span>
                              </div>
                            );
                          }
                          return (
                            <p key={idx} className="text-white">
                              {seg.content}
                            </p>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {isGenerating && (
              <div className="flex items-center gap-2 text-xs text-purple-300 pl-12">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Los personajes están viviendo la escena...</span>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <div className="p-3 sm:p-4 bg-[#231f29] border-t border-white/[0.06]">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2 px-1">
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => wrapSelectionOrInsert("*acción ", "*")}
                  className="text-[11px] bg-[#28242e] hover:bg-white/10 text-purple-200 px-2.5 py-1 rounded-full border border-white/10 transition"
                >
                  *Acción / Escenario*
                </button>
                <button
                  onClick={() => wrapSelectionOrInsert("(pensamiento ", ")")}
                  className="text-[11px] bg-[#28242e] hover:bg-white/10 text-amber-200 px-2.5 py-1 rounded-full border border-white/10 transition"
                >
                  (Pensamiento privado)
                </button>
              </div>

              <div className="flex items-center gap-1.5 text-[11px] text-gray-400">
                <span>Turno para:</span>
                <select
                  value={selectedSpeakerId}
                  onChange={(e) => setSelectedSpeakerId(e.target.value)}
                  className="bg-[#28242e] text-white text-[11px] px-2.5 py-1 rounded-full border border-white/10 focus:outline-none"
                >
                  <option value="auto">Automático (Elenco)</option>
                  {storyCharacters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-end gap-2">
              <textarea
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSendTurn();
                  }
                }}
                rows={2}
                placeholder="Describe el lugar, haz una *acción*, piensa algo entre (paréntesis) o habla..."
                className="flex-1 bg-[#1f1c24] text-sm text-white placeholder-gray-500 px-4 py-2.5 rounded-2xl border border-white/10 focus:outline-none focus:border-white/30 resize-none"
              />
              <button
                onClick={() => handleSendTurn()}
                disabled={isGenerating}
                className="h-11 px-5 rounded-2xl bg-white hover:bg-gray-100 disabled:opacity-50 text-[#1f1c24] font-bold text-xs flex items-center gap-1.5 shadow-lg transition shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Enviar</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function parseMultiCharacterReply(rawReply, storyCharacters) {
  const lines = rawReply.split("\n");
  const blocks = [];
  let currentSpeaker = storyCharacters[0];
  let currentBuffer = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const matchedChar = storyCharacters.find((c) =>
      trimmed.toLowerCase().startsWith(`${c.name.toLowerCase()}:`)
    );
    if (matchedChar) {
      if (currentBuffer.length > 0) {
        blocks.push({
          id: generateId("msg"),
          senderId: currentSpeaker.id,
          senderName: currentSpeaker.name,
          content: currentBuffer.join("\n").trim(),
          timestamp: new Date().toISOString()
        });
      }
      currentSpeaker = matchedChar;
      const contentAfterColon = trimmed.slice(matchedChar.name.length + 1).trim();
      currentBuffer = contentAfterColon ? [contentAfterColon] : [];
    } else {
      currentBuffer.push(trimmed);
    }
  }

  if (currentBuffer.length > 0) {
    blocks.push({
      id: generateId("msg"),
      senderId: currentSpeaker.id,
      senderName: currentSpeaker.name,
      content: currentBuffer.join("\n").trim(),
      timestamp: new Date().toISOString()
    });
  }

  return blocks.length > 0
    ? blocks
    : [
        {
          id: generateId("msg"),
          senderId: storyCharacters[0].id,
          senderName: storyCharacters[0].name,
          content: rawReply,
          timestamp: new Date().toISOString()
        }
      ];
}

// ============================================================================
// VISTA 3: CELULAR INMERSIVO (PROTAGONISTA POR DEFECTO + OPCIÓN ESPIAR OTROS)
// ============================================================================
function ProtagonistPhoneView({
  appData,
  setAppData,
  activeStory,
  setActiveStoryId,
  authorMode,
  showToast
}) {
  const [phoneOwnerId, setPhoneOwnerId] = useState("protagonist");

  const protag = appData.protagonist || {
    id: "protagonist",
    name: "Protagonista",
    handle: "@protagonista",
    gender: "Chica"
  };

  const currentPhoneOwner = useMemo(() => {
    if (phoneOwnerId === "protagonist") return protag;
    return appData.characters.find((c) => c.id === phoneOwnerId) || protag;
  }, [phoneOwnerId, protag, appData.characters]);

  const contacts = useMemo(() => {
    const list = [];
    if (phoneOwnerId !== "protagonist") {
      list.push(protag);
    }
    appData.characters.forEach((c) => {
      if (c.id !== phoneOwnerId) list.push(c);
    });
    return list;
  }, [phoneOwnerId, protag, appData.characters]);

  return (
    <div className="flex flex-col lg:flex-row items-center lg:items-start justify-center gap-6">
      <div className="w-full lg:w-80 bg-[#28242e] rounded-[28px] p-5 border border-white/[0.06] space-y-4">
        <div>
          <span className="text-[10px] uppercase tracking-wider font-bold text-purple-300">
            Privacidad & Perspectiva
          </span>
          <h2 className="text-lg font-bold text-white mt-0.5">Dispositivo Activo</h2>
          <p className="text-xs text-gray-400 mt-1">
            Por defecto manejas el celular de tu protagonista. Solo verás el celular de otro personaje si decides espiarlo aquí.
          </p>
        </div>

        <div className="space-y-2">
          <button
            onClick={() => setPhoneOwnerId("protagonist")}
            className={`w-full p-3 rounded-2xl flex items-center gap-3 border transition text-left ${
              phoneOwnerId === "protagonist"
                ? "bg-white text-[#1f1c24] border-white font-bold shadow"
                : "bg-[#1f1c24] text-white border-white/10 hover:border-white/25"
            }`}
          >
            <img
              src={protag.avatar || getFallbackAvatar(protag.name, protag.gender)}
              alt={protag.name}
              className="w-9 h-9 rounded-full object-cover"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold truncate">{protag.name} (Tú)</p>
              <p
                className={`text-[10px] ${
                  phoneOwnerId === "protagonist" ? "text-gray-600" : "text-gray-400"
                }`}
              >
                Celular Principal
              </p>
            </div>
          </button>

          {appData.characters.length > 0 && (
            <div className="pt-2 border-t border-white/10">
              <p className="text-[11px] font-semibold text-gray-400 mb-2 flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-purple-300" />
                <span>Decidir ver celular de otro personaje:</span>
              </p>
              <div className="space-y-1.5 max-h-52 overflow-y-auto">
                {appData.characters.map((c) => {
                  const selected = phoneOwnerId === c.id;
                  return (
                    <button
                      key={c.id}
                      onClick={() => setPhoneOwnerId(c.id)}
                      className={`w-full p-2.5 rounded-2xl flex items-center gap-2.5 border transition text-left ${
                        selected
                          ? "bg-purple-500/25 border-purple-400 text-white"
                          : "bg-[#1f1c24] border-white/5 text-gray-300 hover:border-white/20"
                      }`}
                    >
                      <img
                        src={c.avatar || getFallbackAvatar(c.name, c.gender)}
                        alt={c.name}
                        className="w-7 h-7 rounded-full object-cover"
                      />
                      <span className="text-xs font-medium truncate flex-1">{c.name}</span>
                      <span className="text-[10px] text-gray-400">{c.gender}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {appData.stories.length > 0 && (
          <div className="pt-2 border-t border-white/10">
            <label className="text-[11px] text-gray-400 block mb-1.5">
              Contexto de Historia vinculado:
            </label>
            <select
              value={activeStory?.id || ""}
              onChange={(e) => setActiveStoryId(e.target.value)}
              className="w-full bg-[#1f1c24] text-xs text-white px-3 py-2 rounded-xl border border-white/10 focus:outline-none"
            >
              {appData.stories.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <ProtagonistPhoneScreen
        appData={appData}
        setAppData={setAppData}
        activeStory={activeStory}
        phoneOwnerId={phoneOwnerId}
        currentPhoneOwner={currentPhoneOwner}
        protag={protag}
        contacts={contacts}
        authorMode={authorMode}
        showToast={showToast}
      />
    </div>
  );
}

function PhoneAppTile({ icon, bg, title, subtitle, onClick }) {
  return (
    <button
      onClick={onClick}
      className="bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 rounded-3xl p-4 flex flex-col items-center text-center transition active:scale-95 group"
    >
      <div
        className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${bg} flex items-center justify-center shadow-lg mb-2.5 group-hover:scale-105 transition-transform`}
      >
        {icon}
      </div>
      <span className="text-xs font-bold text-white">{title}</span>
      <span className="text-[10px] text-gray-400 mt-0.5">{subtitle}</span>
    </button>
  );
}

// ============================================================================
// PANTALLA INTERNA DEL SMARTPHONE (MENSAJERÍA 1-A-1 Y GRUPOS + LLAMADAS + GALERÍA + PULSO)
// ============================================================================
function ProtagonistPhoneScreen({
  appData,
  setAppData,
  activeStory,
  phoneOwnerId,
  currentPhoneOwner,
  protag,
  contacts,
  authorMode,
  showToast
}) {
  const [phoneApp, setPhoneApp] = useState("home");
  const [msgTab, setMsgTab] = useState("chats");
  const [activeDmPartnerId, setActiveDmPartnerId] = useState(null);
  const [dmInput, setDmInput] = useState("");
  const [isTypingDm, setIsTypingDm] = useState(false);

  // Estados de Grupos
  const [activeGroupId, setActiveGroupId] = useState(null);
  const [groupInput, setGroupInput] = useState("");
  const [isGroupReplying, setIsGroupReplying] = useState(false);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [editingGroupData, setEditingGroupData] = useState(null);
  const [editingGroupMsgId, setEditingGroupMsgId] = useState(null);
  const [editingGroupMsgText, setEditingGroupMsgText] = useState("");
  const [editingGroupMsgSender, setEditingGroupMsgSender] = useState("");

  // Estado de Llamadas simuladas
  const [activeCallChar, setActiveCallChar] = useState(null);
  const [callSeconds, setCallSeconds] = useState(0);
  const [callPromptInput, setCallPromptInput] = useState("");
  const [callLines, setCallLines] = useState([]);
  const [isCallSpeaking, setIsCallSpeaking] = useState(false);

  // Estado de Galería
  const [newPhotoUrl, setNewPhotoUrl] = useState("");
  const [newPhotoCaption, setNewPhotoCaption] = useState("");

  // Estado de "Pulso"
  const [pulsoText, setPulsoText] = useState("");
  const [pulsoImage, setPulsoImage] = useState("");
  const [isSimulatingFeed, setIsSimulatingFeed] = useState(false);
  const [replyingPostId, setReplyingPostId] = useState(null);
  const [replyText, setReplyText] = useState("");

  const groupEndRef = useRef(null);
  const dmEndRef = useRef(null);

  useEffect(() => {
    setActiveDmPartnerId(null);
    setActiveGroupId(null);
  }, [phoneOwnerId]);

  useEffect(() => {
    if (!activeCallChar) {
      setCallSeconds(0);
      return;
    }
    const timer = setInterval(() => setCallSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [activeCallChar]);

  const groupsList = appData.phoneData.groups || [];
  const activeGroup = useMemo(
    () => groupsList.find((g) => g.id === activeGroupId) || null,
    [groupsList, activeGroupId]
  );

  const visibleGroups = useMemo(() => {
    if (authorMode) return groupsList;
    return groupsList.filter((g) => (g.memberIds || []).includes(phoneOwnerId));
  }, [groupsList, phoneOwnerId, authorMode]);

  useEffect(() => {
    groupEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeGroup?.messages?.length, isGroupReplying]);

  const getThreadKey = (idA, idB) => {
    const sorted = [idA, idB].sort();
    return `${activeStory?.id || "global"}_${sorted[0]}_${sorted[1]}`;
  };

  const currentDmMessages = useMemo(() => {
    if (!activeDmPartnerId) return [];
    const key = getThreadKey(phoneOwnerId, activeDmPartnerId);
    return appData.phoneData.dms[key] || [];
  }, [appData.phoneData.dms, phoneOwnerId, activeDmPartnerId, activeStory]);

  useEffect(() => {
    dmEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [currentDmMessages.length, isTypingDm]);

  const getParticipantInfo = (id) => {
    if (id === "protagonist") {
      return {
        id: "protagonist",
        name: protag.name,
        gender: protag.gender,
        avatar: protag.avatar || getFallbackAvatar(protag.name, protag.gender),
        nameColor: "text-emerald-300"
      };
    }
    const idx = appData.characters.findIndex((c) => c.id === id);
    const char = idx >= 0 ? appData.characters[idx] : null;
    const palette = [
      "text-purple-300",
      "text-sky-300",
      "text-pink-300",
      "text-amber-300",
      "text-rose-300",
      "text-teal-300"
    ];
    return {
      id,
      name: char?.name || "Miembro",
      gender: char?.gender || "Chica",
      avatar: char?.avatar || getFallbackAvatar(char?.name || "M", char?.gender),
      nameColor: palette[(idx >= 0 ? idx : 0) % palette.length]
    };
  };

  const handleSendDm = async () => {
    if (!dmInput.trim() || !activeDmPartnerId) return;
    const partner = contacts.find((c) => c.id === activeDmPartnerId);
    if (!partner) return;

    const key = getThreadKey(phoneOwnerId, activeDmPartnerId);
    const newMsg = {
      id: generateId("dm"),
      senderId: phoneOwnerId,
      text: dmInput.trim(),
      timestamp: new Date().toISOString()
    };

    const updatedList = [...currentDmMessages, newMsg];
    setAppData((prev) => ({
      ...prev,
      phoneData: {
        ...prev.phoneData,
        dms: { ...prev.phoneData.dms, [key]: updatedList }
      }
    }));
    setDmInput("");

    if (partner.id !== "protagonist") {
      setIsTypingDm(true);
      try {
        const gMeta = getGenderMeta(partner.gender);
        const ownerGender = getGenderMeta(currentPhoneOwner.gender);
        const storyContext = activeStory
          ? `Contexto de la historia actual "${activeStory.title}": ${activeStory.premise}. Memorias: ${(
              activeStory.memories || []
            )
              .map((m) => m.text)
              .join("; ")}`
          : "";

        const historyStr = updatedList
          .slice(-14)
          .map((m) => `${m.senderId === phoneOwnerId ? currentPhoneOwner.name : partner.name}: ${m.text}`)
          .join("\n");

        const reply = await callGeminiAPI({
          systemInstruction: `Eres ${partner.name} (${gMeta.label}). ${gMeta.grammarHint}
Estás chateando por mensajes de celular con ${currentPhoneOwner.name} (${ownerGender.label}).
Personalidad: ${partner.personality || "Natural, expresiva/o"}.
REGLAS: Escribe como una persona real textea por celular (mensajes cortos o medianos, naturales, con su tono propio, sin asteriscos de narración larga, 100% en personaje). ${storyContext}`,
          prompt: `Historial de chat en el celular:\n${historyStr}\n\nResponde como ${partner.name}:`
        });

        const botReply = {
          id: generateId("dm"),
          senderId: partner.id,
          text: reply,
          timestamp: new Date().toISOString()
        };

        setAppData((prev) => ({
          ...prev,
          phoneData: {
            ...prev.phoneData,
            dms: { ...prev.phoneData.dms, [key]: [...updatedList, botReply] }
          }
        }));
      } catch (e) {
        showToast("Error al recibir mensaje.");
      } finally {
        setIsTypingDm(false);
      }
    }
  };

  const handleSaveGroup = (groupPayload) => {
    setAppData((prev) => {
      const existing = prev.phoneData.groups || [];
      const exists = existing.some((g) => g.id === groupPayload.id);
      const updatedGroups = exists
        ? existing.map((g) => (g.id === groupPayload.id ? { ...g, ...groupPayload } : g))
        : [
            {
              ...groupPayload,
              id: generateId("grp"),
              storyId: activeStory?.id || "global",
              messages: [],
              createdAt: new Date().toISOString()
            },
            ...existing
          ];
      return {
        ...prev,
        phoneData: {
          ...prev.phoneData,
          groups: updatedGroups
        }
      };
    });
    setShowGroupModal(false);
    setEditingGroupData(null);
    setMsgTab("groups");
    showToast("Grupo guardado en Mensajería.");
  };

  const handleDeleteGroup = (grpId) => {
    setAppData((prev) => ({
      ...prev,
      phoneData: {
        ...prev.phoneData,
        groups: (prev.phoneData.groups || []).filter((g) => g.id !== grpId)
      }
    }));
    if (activeGroupId === grpId) setActiveGroupId(null);
    showToast("Grupo eliminado.");
  };

  const handleGroupTurn = async (simulateOnlyBots = false) => {
    if (!activeGroup) return;
    const text = groupInput.trim();
    if (!simulateOnlyBots && !text) return;

    let updatedMessages = [...(activeGroup.messages || [])];

    if (!simulateOnlyBots && text) {
      const userMsg = {
        id: generateId("gmsg"),
        senderId: phoneOwnerId,
        text,
        timestamp: new Date().toISOString()
      };
      updatedMessages.push(userMsg);
      setAppData((prev) => ({
        ...prev,
        phoneData: {
          ...prev.phoneData,
          groups: (prev.phoneData.groups || []).map((g) =>
            g.id === activeGroup.id ? { ...g, messages: updatedMessages } : g
          )
        }
      }));
      setGroupInput("");
    }

    const botMembers = (activeGroup.memberIds || [])
      .filter((id) => id !== "protagonist" && (simulateOnlyBots || id !== phoneOwnerId))
      .map((id) => appData.characters.find((c) => c.id === id))
      .filter(Boolean);

    if (botMembers.length === 0) {
      showToast("Agrega personajes bots al grupo para que respondan.");
      return;
    }

    setIsGroupReplying(true);
    try {
      const allMemberNames = (activeGroup.memberIds || [])
        .map((id) => getParticipantInfo(id).name)
        .join(", ");

      const botProfiles = botMembers
        .map((c) => {
          const g = getGenderMeta(c.gender);
          return `- ${c.name} (${g.label} - ${g.grammarHint}): ${c.personality || "Natural"} | Secretos/Lore: ${c.lore || "Ninguno"}`;
        })
        .join("\n");

      const storyContext = activeStory
        ? `Historia activa "${activeStory.title}": ${activeStory.premise}. Memorias clave: ${(
            activeStory.memories || []
          )
            .map((m) => m.text)
            .join("; ")}`
        : "";

      const recentChat = updatedMessages
        .slice(-18)
        .map((m) => `${getParticipantInfo(m.senderId).name}: ${m.text}`)
        .join("\n");

      const systemInstruction = `Simulas un chat grupal de celular (estilo WhatsApp) llamado "${activeGroup.name}".
PROPÓSITO / TEMA DEL GRUPO: ${activeGroup.topic || "Charla entre amigos/conocidos de la historia"}.
MIEMBROS EN EL GRUPO: ${allMemberNames}.

PERFILES DE LOS PERSONAJES QUE PUEDEN ESCRIBIR:
${botProfiles}

${storyContext}

REGLAS ESTRICTAS DE DINÁMICA GRUPAL:
1. Escribe de 2 a 4 mensajes cortos y naturales entre los miembros del grupo, reaccionando al último mensaje o debatiendo entre ellos sobre el tema del grupo.
2. Que se note que son amigos, compañeros o conocidos dentro de la historia: pueden bromear, interrumpirse, responderse directamente uno al otro, usar abreviaciones o expresiones cotidianas naturales según su personalidad.
3. Respeta al 100% el género (Chica/Chico) y la personalidad de cada miembro. Jamás suenes robótico.
4. FORMATO OBLIGATORIO (una línea por mensaje):
NombreExacto: texto del mensaje de chat`;

      const prompt = recentChat
        ? `Historial reciente del grupo "${activeGroup.name}":\n${recentChat}\n\nContinúa la conversación grupal de forma natural:`
        : `El grupo "${activeGroup.name}" (Tema: ${activeGroup.topic}) acaba de activarse. Haz que los miembros empiecen a hablar sobre el tema del grupo:`;

      const rawGroupReply = await callGeminiAPI({ systemInstruction, prompt, temperature: 0.95 });

      const lines = rawGroupReply
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);

      const newBotMsgs = [];
      for (const line of lines) {
        const cleanLine = line.replace(/^[-*•]\s*/, "");
        const matchedBot = botMembers.find((b) =>
          cleanLine.toLowerCase().startsWith(`${b.name.toLowerCase()}:`)
        );
        if (matchedBot) {
          const msgContent = cleanLine.slice(matchedBot.name.length + 1).trim();
          if (msgContent) {
            newBotMsgs.push({
              id: generateId("gmsg"),
              senderId: matchedBot.id,
              text: msgContent,
              timestamp: new Date().toISOString()
            });
          }
        }
      }

      if (newBotMsgs.length > 0) {
        setAppData((prev) => ({
          ...prev,
          phoneData: {
            ...prev.phoneData,
            groups: (prev.phoneData.groups || []).map((g) =>
              g.id === activeGroup.id
                ? { ...g, messages: [...updatedMessages, ...newBotMsgs] }
                : g
            )
          }
        }));
      }
    } catch (e) {
      showToast("Error en el chat grupal. Intenta de nuevo.");
    } finally {
      setIsGroupReplying(false);
    }
  };

  const saveEditedGroupMessage = (msgId) => {
    if (!activeGroup) return;
    setAppData((prev) => ({
      ...prev,
      phoneData: {
        ...prev.phoneData,
        groups: (prev.phoneData.groups || []).map((g) =>
          g.id === activeGroup.id
            ? {
                ...g,
                messages: (g.messages || []).map((m) =>
                  m.id === msgId
                    ? {
                        ...m,
                        text: editingGroupMsgText,
                        senderId: editingGroupMsgSender || m.senderId
                      }
                    : m
                )
              }
            : g
        )
      }
    }));
    setEditingGroupMsgId(null);
    showToast("Mensaje del grupo modificado.");
  };

  const deleteGroupMessage = (msgId) => {
    if (!activeGroup) return;
    setAppData((prev) => ({
      ...prev,
      phoneData: {
        ...prev.phoneData,
        groups: (prev.phoneData.groups || []).map((g) =>
          g.id === activeGroup.id
            ? { ...g, messages: (g.messages || []).filter((m) => m.id !== msgId) }
            : g
        )
      }
    }));
    showToast("Mensaje eliminado del grupo.");
  };

  const startCallWith = async (char) => {
    setActiveCallChar(char);
    setCallLines([]);
    setIsCallSpeaking(true);
    try {
      const gMeta = getGenderMeta(char.gender);
      const opening = await callGeminiAPI({
        systemInstruction: `Eres ${char.name} (${gMeta.label}). Acabas de contestar una llamada de voz de ${currentPhoneOwner.name}. Habla exactamente como lo harías por teléfono: natural, espontáneo, sin narración larga, solo lo que se escucha al otro lado de la línea.`,
        prompt: `Contesta la llamada de ${currentPhoneOwner.name}.`
      });
      setCallLines([{ id: generateId("cl"), speaker: char.name, text: opening }]);
    } catch (e) {
      setCallLines([{ id: generateId("cl"), speaker: char.name, text: "¿Hola?... ¿Me escuchas?" }]);
    } finally {
      setIsCallSpeaking(false);
    }
  };

  const sendCallVoiceTurn = async () => {
    if (!callPromptInput.trim() || !activeCallChar) return;
    const spoken = callPromptInput.trim();
    const nextLines = [...callLines, { id: generateId("cl"), speaker: currentPhoneOwner.name, text: spoken }];
    setCallLines(nextLines);
    setCallPromptInput("");
    setIsCallSpeaking(true);

    try {
      const gMeta = getGenderMeta(activeCallChar.gender);
      const reply = await callGeminiAPI({
        systemInstruction: `Eres ${activeCallChar.name} (${gMeta.label}). Estás en medio de una llamada telefónica con ${currentPhoneOwner.name}. Responde de forma hablada, fluida y en personaje.`,
        prompt: `Conversación telefónica hasta ahora:\n${nextLines
          .map((l) => `${l.speaker}: ${l.text}`)
          .join("\n")}\n\nResponde al teléfono como ${activeCallChar.name}:`
      });
      setCallLines([...nextLines, { id: generateId("cl"), speaker: activeCallChar.name, text: reply }]);
    } catch (e) {
      showToast("Señal débil en la llamada.");
    } finally {
      setIsCallSpeaking(false);
    }
  };

  const handleFileUploadGallery = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setNewPhotoUrl(reader.result);
    reader.readAsDataURL(file);
  };

  const addPhotoToGallery = () => {
    if (!newPhotoUrl.trim()) return;
    const photo = {
      id: generateId("img"),
      ownerId: phoneOwnerId,
      url: newPhotoUrl.trim(),
      caption: newPhotoCaption.trim() || "Foto guardada",
      timestamp: new Date().toISOString()
    };
    setAppData((prev) => ({
      ...prev,
      phoneData: {
        ...prev.phoneData,
        gallery: [photo, ...prev.phoneData.gallery]
      }
    }));
    setNewPhotoUrl("");
    setNewPhotoCaption("");
    showToast("Foto agregada a la galería del celular.");
  };

  const publishPulso = async () => {
    if (!pulsoText.trim() && !pulsoImage.trim()) return;
    const newPost = {
      id: generateId("pulso"),
      storyId: activeStory?.id || "global",
      authorId: phoneOwnerId,
      text: pulsoText.trim(),
      image: pulsoImage.trim() || null,
      likes: [],
      replies: [],
      timestamp: new Date().toISOString()
    };

    setAppData((prev) => ({
      ...prev,
      phoneData: {
        ...prev.phoneData,
        pulsoPosts: [newPost, ...prev.phoneData.pulsoPosts]
      }
    }));
    setPulsoText("");
    setPulsoImage("");

    if (appData.characters.length > 0) {
      triggerCharactersPulsoActivity(newPost);
    }
  };

  const triggerCharactersPulsoActivity = async (targetPost = null) => {
    if (appData.characters.length === 0) {
      showToast("Crea personajes primero para ver sus publicaciones.");
      return;
    }
    setIsSimulatingFeed(true);
    try {
      const charsDesc = appData.characters
        .map((c) => `${c.name} (${c.gender}, handle ${c.handle || "@" + c.name}): ${c.personality || ""}`)
        .join("\n");

      const storyCtx = activeStory
        ? `Historia activa: "${activeStory.title}". Premisa: ${activeStory.premise}. Memorias: ${(
            activeStory.memories || []
          )
            .map((m) => m.text)
            .join("; ")}`
        : "";

      if (targetPost) {
        const postAuthor =
          targetPost.authorId === "protagonist"
            ? protag.name
            : appData.characters.find((c) => c.id === targetPost.authorId)?.name || "Alguien";

        const prompt = `${storyCtx}
Personajes disponibles:
${charsDesc}

${postAuthor} acaba de publicar en la red social "Pulso":
"${targetPost.text}" ${targetPost.image ? "[Incluye una foto]" : ""}

Elige 1 o 2 personajes que responderían a esta publicación según su relación y personalidad. Devuelve SOLO líneas con formato:
NombreExacto: comentario corto estilo red social (máximo 140 caracteres, natural, sin hashtags robóticos).`;

        const raw = await callGeminiAPI({
          systemInstruction:
            "Simulas respuestas reales de personajes en una red social tipo Twitter llamada Pulso. Respeta el género de cada personaje y su personalidad.",
          prompt
        });

        const replyLines = raw
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean);

        const parsedReplies = [];
        for (const line of replyLines) {
          const ch = appData.characters.find((c) =>
            line.toLowerCase().startsWith(`${c.name.toLowerCase()}:`)
          );
          if (ch) {
            parsedReplies.push({
              id: generateId("rep"),
              authorId: ch.id,
              text: line.slice(ch.name.length + 1).trim(),
              timestamp: new Date().toISOString()
            });
          }
        }

        if (parsedReplies.length > 0) {
          setAppData((prev) => ({
            ...prev,
            phoneData: {
              ...prev.phoneData,
              pulsoPosts: prev.phoneData.pulsoPosts.map((p) =>
                p.id === targetPost.id
                  ? {
                      ...p,
                      likes: Array.from(new Set([...p.likes, ...parsedReplies.map((r) => r.authorId)])),
                      replies: [...p.replies, ...parsedReplies]
                    }
                  : p
              )
            }
          }));
        }
      } else {
        const randomChar =
          appData.characters[Math.floor(Math.random() * appData.characters.length)];
        const gMeta = getGenderMeta(randomChar.gender);
        const postContent = await callGeminiAPI({
          systemInstruction: `Eres ${randomChar.name} (${gMeta.label}). ${gMeta.grammarHint}
Personalidad: ${randomChar.personality || "Auténtica/o"}.
Publica un estado corto en la red social "Pulso" (estilo Twitter/X). Puede ser un pensamiento indirecto, algo que estás haciendo ahora o una indirecta hacia ${protag.name} u otro personaje. Máximo 180 caracteres. Solo escribe el texto del post.`,
          prompt: `${storyCtx}\nEscribe tu publicación en Pulso:`
        });

        const charPost = {
          id: generateId("pulso"),
          storyId: activeStory?.id || "global",
          authorId: randomChar.id,
          text: postContent.replace(/^["']|["']$/g, ""),
          image: null,
          likes: [],
          replies: [],
          timestamp: new Date().toISOString()
        };

        setAppData((prev) => ({
          ...prev,
          phoneData: {
            ...prev.phoneData,
            pulsoPosts: [charPost, ...prev.phoneData.pulsoPosts]
          }
        }));
        showToast(`${randomChar.name} publicó un nuevo Pulso.`);
      }
    } catch (e) {
      showToast("Error al actualizar Pulso.");
    } finally {
      setIsSimulatingFeed(false);
    }
  };

  const addManualReplyToPulso = (postId) => {
    if (!replyText.trim()) return;
    setAppData((prev) => ({
      ...prev,
      phoneData: {
        ...prev.phoneData,
        pulsoPosts: prev.phoneData.pulsoPosts.map((p) =>
          p.id === postId
            ? {
                ...p,
                replies: [
                  ...p.replies,
                  {
                    id: generateId("rep"),
                    authorId: phoneOwnerId,
                    text: replyText.trim(),
                    timestamp: new Date().toISOString()
                  }
                ]
              }
            : p
        )
      }
    }));
    setReplyText("");
    setReplyingPostId(null);
  };

  const toggleLikePulso = (postId) => {
    setAppData((prev) => ({
      ...prev,
      phoneData: {
        ...prev.phoneData,
        pulsoPosts: prev.phoneData.pulsoPosts.map((p) => {
          if (p.id !== postId) return p;
          const liked = p.likes.includes(phoneOwnerId);
          return {
            ...p,
            likes: liked ? p.likes.filter((id) => id !== phoneOwnerId) : [...p.likes, phoneOwnerId]
          };
        })
      }
    }));
  };

  const formatCallTimer = (secs) => {
    const m = String(Math.floor(secs / 60)).padStart(2, "0");
    const s = String(secs % 60).padStart(2, "0");
    return `${m}:${s}`;
  };

  return (
    <>
      <div className="w-full max-w-[400px] h-[720px] bg-[#121016] rounded-[46px] p-3 border-[4px] border-[#342f3d] shadow-[0_25px_70px_rgba(0,0,0,0.75)] flex flex-col relative overflow-hidden">
        <div className="w-28 h-6 bg-black rounded-full mx-auto mb-2 flex items-center justify-between px-3 shrink-0">
          <span className="w-2 h-2 rounded-full bg-[#1f1c24]" />
          <span className="text-[9px] text-gray-400 font-semibold truncate max-w-[70px]">
            {currentPhoneOwner.name}
          </span>
        </div>

        <div className="px-4 py-1 flex items-center justify-between text-[11px] text-gray-300 font-semibold shrink-0">
          <span>
            {new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}
          </span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10">
            {phoneOwnerId === "protagonist" ? "Tu Teléfono" : `Viendo: ${currentPhoneOwner.name}`}
          </span>
          <span>5G • 98%</span>
        </div>

        <div className="flex-1 bg-[#1b1822] rounded-[34px] mt-1.5 overflow-hidden flex flex-col border border-white/[0.06]">
          {phoneApp === "home" && (
            <div className="flex-1 p-5 flex flex-col justify-between bg-gradient-to-b from-[#262033] via-[#1b1822] to-[#141218]">
              <div className="bg-white/[0.06] backdrop-blur-md rounded-3xl p-4 border border-white/10 flex items-center gap-3">
                <img
                  src={
                    currentPhoneOwner.avatar ||
                    getFallbackAvatar(currentPhoneOwner.name, currentPhoneOwner.gender)
                  }
                  alt={currentPhoneOwner.name}
                  className="w-12 h-12 rounded-2xl object-cover"
                />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">{currentPhoneOwner.name}</p>
                  <p className="text-[11px] text-purple-200 truncate">
                    {currentPhoneOwner.handle || `@${currentPhoneOwner.name.toLowerCase()}`}
                  </p>
                  <p className="text-[10px] text-gray-400 mt-0.5">
                    {contacts.length} contactos • {visibleGroups.length} grupos
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 my-auto">
                <PhoneAppTile
                  icon={<MessageCircle className="w-7 h-7 text-white" />}
                  bg="from-emerald-500 to-teal-700"
                  title="Mensajería"
                  subtitle="Chats y Grupos"
                  onClick={() => setPhoneApp("messages")}
                />
                <PhoneAppTile
                  icon={<Phone className="w-7 h-7 text-white" />}
                  bg="from-sky-500 to-indigo-700"
                  title="Llamadas"
                  subtitle="Voz en vivo"
                  onClick={() => setPhoneApp("calls")}
                />
                <PhoneAppTile
                  icon={<ImageIcon className="w-7 h-7 text-white" />}
                  bg="from-amber-500 to-rose-600"
                  title="Galería"
                  subtitle={`${appData.phoneData.gallery.length} fotos`}
                  onClick={() => setPhoneApp("gallery")}
                />
                <PhoneAppTile
                  icon={<Sparkles className="w-7 h-7 text-white" />}
                  bg="from-purple-500 to-fuchsia-700"
                  title="Pulso"
                  subtitle="Red social"
                  onClick={() => setPhoneApp("pulso")}
                />
              </div>

              <p className="text-center text-[10px] text-gray-500">
                Sistema inmersivo • Sin distracciones externas
              </p>
            </div>
          )}

          {phoneApp === "messages" && (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="px-3.5 py-2.5 bg-[#24202d] border-b border-white/10 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    onClick={() => {
                      if (activeDmPartnerId) setActiveDmPartnerId(null);
                      else if (activeGroupId) setActiveGroupId(null);
                      else setPhoneApp("home");
                    }}
                    className="p-1.5 rounded-full hover:bg-white/10 text-white shrink-0"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <div className="min-w-0">
                    <span className="font-bold text-sm text-white truncate block">
                      {activeDmPartnerId
                        ? contacts.find((c) => c.id === activeDmPartnerId)?.name
                        : activeGroup
                        ? activeGroup.name
                        : "Mensajes"}
                    </span>
                    {activeGroup && (
                      <span className="text-[10px] text-gray-400 truncate block">
                        {(activeGroup.memberIds || [])
                          .map((id) => getParticipantInfo(id).name)
                          .join(", ")}
                      </span>
                    )}
                  </div>
                </div>

                {!activeDmPartnerId && !activeGroup && (
                  <button
                    onClick={() => {
                      setEditingGroupData(null);
                      setShowGroupModal(true);
                    }}
                    className="bg-emerald-500 hover:bg-emerald-400 text-white text-[11px] font-bold px-3 py-1.5 rounded-full flex items-center gap-1 shrink-0 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Grupo</span>
                  </button>
                )}

                {activeGroup && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => {
                        setEditingGroupData(activeGroup);
                        setShowGroupModal(true);
                      }}
                      className="p-1.5 rounded-full hover:bg-white/10 text-gray-300"
                      title="Editar grupo y miembros"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {authorMode && (
                      <button
                        onClick={() => handleDeleteGroup(activeGroup.id)}
                        className="p-1.5 rounded-full hover:bg-red-500/20 text-red-300"
                        title="Eliminar grupo"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {!activeDmPartnerId && !activeGroup && (
                <div className="px-3 pt-2.5 pb-1 bg-[#1e1a26] border-b border-white/5 flex gap-2">
                  <button
                    onClick={() => setMsgTab("chats")}
                    className={`flex-1 py-1.5 rounded-full text-xs font-bold transition ${
                      msgTab === "chats"
                        ? "bg-white text-[#1f1c24]"
                        : "bg-[#28242e] text-gray-400 hover:text-white"
                    }`}
                  >
                    Privados ({contacts.length})
                  </button>
                  <button
                    onClick={() => setMsgTab("groups")}
                    className={`flex-1 py-1.5 rounded-full text-xs font-bold transition flex items-center justify-center gap-1 ${
                      msgTab === "groups"
                        ? "bg-white text-[#1f1c24]"
                        : "bg-[#28242e] text-gray-400 hover:text-white"
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Grupos ({visibleGroups.length})</span>
                  </button>
                </div>
              )}

              {!activeDmPartnerId && !activeGroup && msgTab === "chats" && (
                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                  {contacts.length === 0 ? (
                    <p className="text-xs text-gray-400 text-center py-12">
                      Aún no hay contactos. Crea personajes para chatear con ellos.
                    </p>
                  ) : (
                    contacts.map((c) => {
                      const key = getThreadKey(phoneOwnerId, c.id);
                      const thread = appData.phoneData.dms[key] || [];
                      const last = thread[thread.length - 1];
                      return (
                        <button
                          key={c.id}
                          onClick={() => setActiveDmPartnerId(c.id)}
                          className="w-full p-3 rounded-2xl bg-[#24202d] hover:bg-[#2d2838] flex items-center gap-3 text-left transition"
                        >
                          <img
                            src={c.avatar || getFallbackAvatar(c.name, c.gender)}
                            alt={c.name}
                            className="w-11 h-11 rounded-full object-cover shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex justify-between items-center">
                              <span className="text-xs font-bold text-white truncate">{c.name}</span>
                              {last && (
                                <span className="text-[10px] text-gray-400">
                                  {formatTime(last.timestamp)}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-gray-400 truncate mt-0.5">
                              {last ? last.text : "Toca para enviar un mensaje..."}
                            </p>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}

              {!activeDmPartnerId && !activeGroup && msgTab === "groups" && (
                <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                  {visibleGroups.length === 0 ? (
                    <div className="text-center py-10 px-4 space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-300 flex items-center justify-center mx-auto">
                        <Users className="w-6 h-6" />
                      </div>
                      <p className="text-xs text-gray-300 font-semibold">
                        No hay grupos creados todavía
                      </p>
                      <p className="text-[11px] text-gray-400">
                        Crea un grupo para que los personajes hablen entre sí sobre planes, secretos o temas de la historia.
                      </p>
                      <button
                        onClick={() => {
                          setEditingGroupData(null);
                          setShowGroupModal(true);
                        }}
                        className="bg-white text-[#1f1c24] text-xs font-bold px-4 py-2 rounded-full"
                      >
                        + Crear Primer Grupo
                      </button>
                    </div>
                  ) : (
                    visibleGroups.map((grp) => {
                      const lastMsg = (grp.messages || [])[grp.messages.length - 1];
                      const lastSender = lastMsg ? getParticipantInfo(lastMsg.senderId) : null;
                      return (
                        <button
                          key={grp.id}
                          onClick={() => setActiveGroupId(grp.id)}
                          className="w-full p-3 rounded-2xl bg-[#24202d] hover:bg-[#2d2838] flex items-center gap-3 text-left transition border border-white/5"
                        >
                          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-500/30 to-purple-500/30 border border-white/15 flex items-center justify-center shrink-0">
                            <Users className="w-5 h-5 text-emerald-200" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex justify-between items-center gap-1">
                              <span className="text-xs font-bold text-white truncate">
                                {grp.name}
                              </span>
                              <span className="text-[10px] text-gray-400 shrink-0">
                                {(grp.memberIds || []).length} miembros
                              </span>
                            </div>
                            <p className="text-[10px] text-emerald-300/80 truncate">
                              {grp.topic || "Grupo de chat"}
                            </p>
                            <p className="text-[11px] text-gray-400 truncate mt-0.5">
                              {lastMsg
                                ? `${lastSender.name}: ${lastMsg.text}`
                                : "Toca para abrir el grupo..."}
                            </p>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}

              {activeDmPartnerId && (
                <>
                  <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                    {currentDmMessages.map((m) => {
                      const mine = m.senderId === phoneOwnerId;
                      return (
                        <div
                          key={m.id}
                          className={`flex flex-col ${mine ? "items-end" : "items-start"}`}
                        >
                          <div
                            className={`max-w-[82%] px-3.5 py-2 rounded-2xl text-xs leading-relaxed ${
                              mine
                                ? "bg-emerald-600 text-white rounded-br-xs"
                                : "bg-[#2a2535] text-gray-100 rounded-bl-xs"
                            }`}
                          >
                            {m.text}
                          </div>
                          <span className="text-[9px] text-gray-500 mt-0.5 px-1">
                            {formatTime(m.timestamp)}
                          </span>
                        </div>
                      );
                    })}
                    {isTypingDm && (
                      <div className="text-[11px] text-emerald-300 italic px-2">
                        Escribiendo...
                      </div>
                    )}
                    <div ref={dmEndRef} />
                  </div>

                  <div className="p-2.5 bg-[#24202d] border-t border-white/10 flex items-center gap-2">
                    <input
                      type="text"
                      value={dmInput}
                      onChange={(e) => setDmInput(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleSendDm()}
                      placeholder="Mensaje..."
                      className="flex-1 bg-[#1b1822] text-xs text-white px-3.5 py-2 rounded-full border border-white/10 focus:outline-none"
                    />
                    <button
                      onClick={handleSendDm}
                      className="w-8 h-8 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              )}

              {activeGroup && (
                <>
                  <div className="px-3 py-2 bg-[#201c28] border-b border-white/10 flex items-center justify-between gap-2">
                    <p className="text-[10px] text-gray-300 truncate flex-1">
                      <span className="text-emerald-300 font-bold">Tema: </span>
                      {activeGroup.topic || "General"}
                    </p>
                    <button
                      onClick={() => handleGroupTurn(true)}
                      disabled={isGroupReplying}
                      className="text-[10px] bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 px-2.5 py-1 rounded-full border border-emerald-400/30 shrink-0 transition"
                    >
                      {isGroupReplying ? "Escribiendo..." : "✨ Que charlen"}
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                    {(activeGroup.messages || []).length === 0 && (
                      <div className="text-center py-8 px-3">
                        <p className="text-[11px] text-gray-400 mb-2">
                          Grupo creado. Escribe un mensaje o pulsa{" "}
                          <span className="text-emerald-300 font-semibold">"✨ Que charlen"</span>{" "}
                          para que los miembros empiecen a hablar entre sí.
                        </p>
                      </div>
                    )}

                    {(activeGroup.messages || []).map((m) => {
                      const mine = m.senderId === phoneOwnerId;
                      const sender = getParticipantInfo(m.senderId);
                      const isEditingThis = editingGroupMsgId === m.id;

                      return (
                        <div
                          key={m.id}
                          className={`flex gap-2 group ${mine ? "flex-row-reverse" : "flex-row"}`}
                        >
                          {!mine && (
                            <img
                              src={sender.avatar}
                              alt={sender.name}
                              className="w-7 h-7 rounded-full object-cover shrink-0 mt-1"
                            />
                          )}

                          <div
                            className={`max-w-[80%] flex flex-col ${
                              mine ? "items-end" : "items-start"
                            }`}
                          >
                            {isEditingThis ? (
                              <div className="bg-[#16141a] border border-emerald-400/50 rounded-2xl p-2.5 space-y-2 w-56">
                                <select
                                  value={editingGroupMsgSender}
                                  onChange={(e) => setEditingGroupMsgSender(e.target.value)}
                                  className="w-full bg-[#28242e] text-[10px] text-white px-2 py-1 rounded-lg"
                                >
                                  {(activeGroup.memberIds || []).map((mid) => (
                                    <option key={mid} value={mid}>
                                      {getParticipantInfo(mid).name}
                                    </option>
                                  ))}
                                </select>
                                <textarea
                                  value={editingGroupMsgText}
                                  onChange={(e) => setEditingGroupMsgText(e.target.value)}
                                  rows={2}
                                  className="w-full bg-[#28242e] text-xs text-white p-1.5 rounded-lg resize-none focus:outline-none"
                                />
                                <div className="flex justify-end gap-1.5">
                                  <button
                                    onClick={() => setEditingGroupMsgId(null)}
                                    className="text-[10px] text-gray-400 px-2"
                                  >
                                    Cancelar
                                  </button>
                                  <button
                                    onClick={() => saveEditedGroupMessage(m.id)}
                                    className="text-[10px] bg-white text-[#1f1c24] font-bold px-2.5 py-0.5 rounded-full"
                                  >
                                    Guardar
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div
                                className={`px-3 py-2 rounded-2xl text-xs leading-relaxed relative ${
                                  mine
                                    ? "bg-emerald-600 text-white rounded-br-xs"
                                    : "bg-[#2a2535] text-gray-100 rounded-bl-xs"
                                }`}
                              >
                                {!mine && (
                                  <p className={`text-[10px] font-bold mb-0.5 ${sender.nameColor}`}>
                                    {sender.name}
                                  </p>
                                )}
                                <p>{m.text}</p>
                              </div>
                            )}

                            <div className="flex items-center gap-1.5 mt-0.5 px-1">
                              <span className="text-[9px] text-gray-500">
                                {formatTime(m.timestamp)}
                              </span>
                              {authorMode && !isEditingThis && (
                                <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 transition">
                                  <button
                                    onClick={() => {
                                      setEditingGroupMsgId(m.id);
                                      setEditingGroupMsgText(m.text);
                                      setEditingGroupMsgSender(m.senderId);
                                    }}
                                    className="text-gray-400 hover:text-white"
                                    title="Editar mensaje"
                                  >
                                    <Edit3 className="w-2.5 h-2.5" />
                                  </button>
                                  <button
                                    onClick={() => deleteGroupMessage(m.id)}
                                    className="text-gray-400 hover:text-red-400"
                                    title="Eliminar mensaje"
                                  >
                                    <Trash2 className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}

                    {isGroupReplying && (
                      <div className="text-[11px] text-emerald-300 italic px-2">
                        Varios miembros escribiendo...
                      </div>
                    )}
                    <div ref={groupEndRef} />
                  </div>

                  <div className="p-2.5 bg-[#24202d] border-t border-white/10 flex items-center gap-2">
                    <input
                      type="text"
                      value={groupInput}
                      onChange={(e) => setGroupInput(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleGroupTurn(false)}
                      placeholder={`Escribir como ${currentPhoneOwner.name}...`}
                      className="flex-1 bg-[#1b1822] text-xs text-white px-3.5 py-2 rounded-full border border-white/10 focus:outline-none"
                    />
                    <button
                      onClick={() => handleGroupTurn(false)}
                      disabled={isGroupReplying}
                      className="w-8 h-8 rounded-full bg-emerald-500 disabled:opacity-50 text-white flex items-center justify-center shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {phoneApp === "calls" && (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="px-4 py-3 bg-[#24202d] border-b border-white/10 flex items-center gap-2">
                <button
                  onClick={() => {
                    setActiveCallChar(null);
                    setPhoneApp("home");
                  }}
                  className="p-1.5 rounded-full hover:bg-white/10 text-white"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="font-bold text-sm text-white">Llamadas</span>
              </div>

              {!activeCallChar ? (
                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                  <p className="text-[11px] text-gray-400 px-1 mb-1">
                    Toca un contacto para iniciar una llamada de voz simulada:
                  </p>
                  {contacts.map((c) => (
                    <div
                      key={c.id}
                      className="p-3 rounded-2xl bg-[#24202d] flex items-center justify-between"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={c.avatar || getFallbackAvatar(c.name, c.gender)}
                          alt={c.name}
                          className="w-10 h-10 rounded-full object-cover"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{c.name}</p>
                          <p className="text-[10px] text-gray-400">{c.gender} • Móvil</p>
                        </div>
                      </div>
                      <button
                        onClick={() => startCallWith(c)}
                        className="w-9 h-9 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white flex items-center justify-center shadow"
                      >
                        <Phone className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex-1 flex flex-col justify-between p-4 bg-gradient-to-b from-[#1e2638] to-[#15131b]">
                  <div className="text-center pt-2">
                    <img
                      src={activeCallChar.avatar || getFallbackAvatar(activeCallChar.name, activeCallChar.gender)}
                      alt={activeCallChar.name}
                      className="w-20 h-20 rounded-full object-cover mx-auto ring-4 ring-sky-400/30 animate-pulse"
                    />
                    <h3 className="text-base font-bold text-white mt-2">{activeCallChar.name}</h3>
                    <p className="text-xs text-sky-300 font-mono">
                      En llamada • {formatCallTimer(callSeconds)}
                    </p>
                  </div>

                  <div className="flex-1 my-3 overflow-y-auto space-y-2 bg-black/25 rounded-2xl p-3 border border-white/5">
                    {callLines.map((l) => (
                      <div key={l.id} className="text-xs">
                        <span className="font-bold text-sky-300">{l.speaker}: </span>
                        <span className="text-gray-200">"{l.text}"</span>
                      </div>
                    ))}
                    {isCallSpeaking && (
                      <p className="text-[11px] text-sky-300 animate-pulse">Hablando...</p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={callPromptInput}
                        onChange={(e) => setCallPromptInput(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && sendCallVoiceTurn()}
                        placeholder="Di algo por el micrófono..."
                        className="flex-1 bg-white/10 text-xs text-white px-3 py-2 rounded-full focus:outline-none"
                      />
                      <button
                        onClick={sendCallVoiceTurn}
                        className="px-3 py-2 rounded-full bg-sky-500 text-white text-xs font-bold"
                      >
                        Hablar
                      </button>
                    </div>
                    <button
                      onClick={() => setActiveCallChar(null)}
                      className="w-full py-2.5 rounded-full bg-red-500 hover:bg-red-600 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                    >
                      <PhoneOff className="w-4 h-4" />
                      <span>Colgar</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {phoneApp === "gallery" && (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="px-4 py-3 bg-[#24202d] border-b border-white/10 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setPhoneApp("home")}
                    className="p-1.5 rounded-full hover:bg-white/10 text-white"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="font-bold text-sm text-white">Galería</span>
                </div>
              </div>

              <div className="p-3 bg-[#211d29] border-b border-white/10 space-y-2">
                <div className="flex items-center gap-2">
                  <label className="cursor-pointer bg-white/10 hover:bg-white/15 text-white text-[11px] font-semibold px-3 py-1.5 rounded-full flex items-center gap-1 shrink-0">
                    <Camera className="w-3.5 h-3.5" />
                    <span>Subir Foto</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleFileUploadGallery}
                      className="hidden"
                    />
                  </label>
                  <input
                    type="text"
                    value={newPhotoUrl}
                    onChange={(e) => setNewPhotoUrl(e.target.value)}
                    placeholder="O pega URL de imagen..."
                    className="flex-1 bg-[#1b1822] text-[11px] text-white px-2.5 py-1.5 rounded-full border border-white/10 focus:outline-none"
                  />
                </div>
                {newPhotoUrl && (
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newPhotoCaption}
                      onChange={(e) => setNewPhotoCaption(e.target.value)}
                      placeholder="Descripción de la foto..."
                      className="flex-1 bg-[#1b1822] text-[11px] text-white px-2.5 py-1.5 rounded-full border border-white/10"
                    />
                    <button
                      onClick={addPhotoToGallery}
                      className="bg-white text-[#1f1c24] text-[11px] font-bold px-3 py-1.5 rounded-full"
                    >
                      Guardar
                    </button>
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-3 grid grid-cols-2 gap-2.5 content-start">
                {appData.phoneData.gallery.length === 0 ? (
                  <p className="col-span-2 text-xs text-gray-400 text-center py-10">
                    La galería está vacía. Sube fotos para usarlas también en Pulso.
                  </p>
                ) : (
                  appData.phoneData.gallery.map((img) => (
                    <div
                      key={img.id}
                      className="relative rounded-2xl overflow-hidden aspect-square bg-black/40 group border border-white/10"
                    >
                      <img src={img.url} alt={img.caption} className="w-full h-full object-cover" />
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-2">
                        <p className="text-[10px] text-white truncate">{img.caption}</p>
                      </div>
                      <button
                        onClick={() => {
                          setPulsoImage(img.url);
                          setPhoneApp("pulso");
                        }}
                        className="opacity-0 group-hover:opacity-100 absolute top-1.5 right-1.5 bg-purple-600 text-white text-[9px] font-bold px-2 py-0.5 rounded-full transition"
                      >
                        Publicar
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {phoneApp === "pulso" && (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="px-4 py-3 bg-[#24202d] border-b border-white/10 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setPhoneApp("home")}
                    className="p-1.5 rounded-full hover:bg-white/10 text-white"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="font-extrabold text-sm text-purple-300 tracking-tight">
                    Pulso
                  </span>
                </div>
                <button
                  onClick={() => triggerCharactersPulsoActivity(null)}
                  disabled={isSimulatingFeed}
                  className="text-[10px] bg-purple-500/20 hover:bg-purple-500/30 text-purple-200 px-2.5 py-1 rounded-full border border-purple-400/30 transition"
                >
                  {isSimulatingFeed ? "Actualizando..." : "✨ Actividad Bots"}
                </button>
              </div>

              <div className="p-3 bg-[#211d29] border-b border-white/10 space-y-2">
                <textarea
                  value={pulsoText}
                  onChange={(e) => setPulsoText(e.target.value)}
                  rows={2}
                  placeholder={`¿Qué está pasando, ${currentPhoneOwner.name}?`}
                  className="w-full bg-transparent text-xs text-white placeholder-gray-500 focus:outline-none resize-none"
                />
                {pulsoImage && (
                  <div className="relative w-20 h-20 rounded-xl overflow-hidden border border-white/15">
                    <img src={pulsoImage} alt="Adjunto" className="w-full h-full object-cover" />
                    <button
                      onClick={() => setPulsoImage("")}
                      className="absolute top-1 right-1 w-4 h-4 rounded-full bg-black/70 text-white flex items-center justify-center"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <label className="cursor-pointer text-purple-300 hover:text-white p-1">
                      <ImageIcon className="w-4 h-4" />
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const r = new FileReader();
                          r.onload = () => setPulsoImage(r.result);
                          r.readAsDataURL(f);
                        }}
                        className="hidden"
                      />
                    </label>
                    {appData.phoneData.gallery.length > 0 && (
                      <button
                        onClick={() =>
                          setPulsoImage(appData.phoneData.gallery[0].url)
                        }
                        className="text-[10px] text-gray-400 hover:text-white"
                      >
                        + Última de galería
                      </button>
                    )}
                  </div>
                  <button
                    onClick={publishPulso}
                    className="bg-white text-[#1f1c24] font-bold text-[11px] px-3.5 py-1 rounded-full"
                  >
                    Publicar Pulso
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
                {appData.phoneData.pulsoPosts.length === 0 ? (
                  <p className="text-xs text-gray-400 text-center py-10 px-4">
                    Aún no hay Pulsos. Publica algo o toca "Actividad Bots" para que los personajes suban sus cosas.
                  </p>
                ) : (
                  appData.phoneData.pulsoPosts.map((post) => {
                    const author =
                      post.authorId === "protagonist"
                        ? protag
                        : appData.characters.find((c) => c.id === post.authorId) || {
                            name: "Personaje",
                            handle: "@usuario"
                          };
                    const likedByMe = post.likes.includes(phoneOwnerId);

                    return (
                      <div key={post.id} className="p-3.5 space-y-2">
                        <div className="flex items-start gap-2.5">
                          <img
                            src={author.avatar || getFallbackAvatar(author.name, author.gender)}
                            alt={author.name}
                            className="w-8 h-8 rounded-full object-cover shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between">
                              <p className="text-xs font-bold text-white truncate">
                                {author.name}{" "}
                                <span className="font-normal text-[10px] text-gray-400">
                                  {author.handle || `@${author.name.toLowerCase()}`}
                                </span>
                              </p>
                              {authorMode && (
                                <button
                                  onClick={() =>
                                    setAppData((prev) => ({
                                      ...prev,
                                      phoneData: {
                                        ...prev.phoneData,
                                        pulsoPosts: prev.phoneData.pulsoPosts.filter(
                                          (x) => x.id !== post.id
                                        )
                                      }
                                    }))
                                  }
                                  className="text-gray-500 hover:text-red-400"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                            <p className="text-xs text-gray-100 mt-1 whitespace-pre-line">
                              {post.text}
                            </p>
                            {post.image && (
                              <img
                                src={post.image}
                                alt="Pulso media"
                                className="mt-2 rounded-2xl max-h-44 w-full object-cover border border-white/10"
                              />
                            )}

                            <div className="flex items-center gap-5 mt-2.5 text-[11px] text-gray-400">
                              <button
                                onClick={() => toggleLikePulso(post.id)}
                                className={`flex items-center gap-1 ${
                                  likedByMe ? "text-pink-400 font-bold" : "hover:text-pink-300"
                                }`}
                              >
                                <Heart className="w-3.5 h-3.5" />
                                <span>{post.likes.length}</span>
                              </button>
                              <button
                                onClick={() =>
                                  setReplyingPostId(replyingPostId === post.id ? null : post.id)
                                }
                                className="flex items-center gap-1 hover:text-purple-300"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span>{post.replies.length}</span>
                              </button>
                              <button
                                onClick={() => triggerCharactersPulsoActivity(post)}
                                className="text-[10px] text-purple-300 hover:underline ml-auto"
                              >
                                Que respondan bots
                              </button>
                            </div>

                            {replyingPostId === post.id && (
                              <div className="mt-2 flex gap-1.5">
                                <input
                                  type="text"
                                  value={replyText}
                                  onChange={(e) => setReplyText(e.target.value)}
                                  onKeyDown={(e) =>
                                    e.key === "Enter" && addManualReplyToPulso(post.id)
                                  }
                                  placeholder="Responder..."
                                  className="flex-1 bg-[#28242e] text-[11px] text-white px-2.5 py-1 rounded-full"
                                />
                                <button
                                  onClick={() => addManualReplyToPulso(post.id)}
                                  className="bg-white text-[#1f1c24] text-[10px] font-bold px-2.5 py-1 rounded-full"
                                >
                                  Enviar
                                </button>
                              </div>
                            )}

                            {post.replies.length > 0 && (
                              <div className="mt-2 pl-2.5 border-l border-white/15 space-y-1.5">
                                {post.replies.map((rep) => {
                                  const repAuth =
                                    rep.authorId === "protagonist"
                                      ? protag
                                      : appData.characters.find((c) => c.id === rep.authorId) || {
                                          name: "Bot"
                                        };
                                  return (
                                    <div key={rep.id} className="text-[11px]">
                                      <span className="font-bold text-purple-200">
                                        {repAuth.name}:{" "}
                                      </span>
                                      <span className="text-gray-300">{rep.text}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        <button
          onClick={() => setPhoneApp("home")}
          className="w-28 h-1.5 bg-white/30 hover:bg-white/60 rounded-full mx-auto mt-2.5 mb-0.5 transition shrink-0"
          title="Volver al inicio del celular"
        />
      </div>

      {showGroupModal && (
        <GroupChatModal
          initialData={editingGroupData}
          characters={appData.characters}
          protagonist={protag}
          onClose={() => {
            setShowGroupModal(false);
            setEditingGroupData(null);
          }}
          onSave={handleSaveGroup}
        />
      )}
    </>
  );
}

// ============================================================================
// VISTA 4: NUBE, GOOGLE DRIVE Y RECUPERADOR DE SESIONES PREVIAS
// ============================================================================
function CloudBackupView({ appData, setAppData, saveStatus, showToast }) {
  const [driveStatus, setDriveStatus] = useState("Listo para exportar o importar");
  const [foundSnapshots, setFoundSnapshots] = useState([]);

  // Escanea localStorage en busca de sesiones o copias espejo guardadas
  const scanBrowserStorage = () => {
    const snapshots = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        const raw = localStorage.getItem(key);
        if (!raw || !raw.startsWith("{")) continue;
        try {
          const parsed = JSON.parse(raw);
          if (parsed && (parsed.stories || parsed.characters || parsed.protagonist)) {
            const normalized = migrateAndNormalizeState(parsed);
            snapshots.push({
              key,
              storiesCount: normalized.stories.length,
              charsCount: normalized.characters.length,
              messagesCount: normalized.stories.reduce(
                (acc, s) => acc + (s.messages?.length || 0),
                0
              ),
              groupsCount: normalized.phoneData.groups.length,
              protagName: normalized.protagonist?.name || "Sin protagonista",
              data: normalized
            });
          }
        } catch (_) {}
      }
    } catch (e) {}
    setFoundSnapshots(snapshots);
    if (snapshots.length === 0) {
      showToast("No se encontraron copias adicionales en el navegador.");
    } else {
      showToast(`Se encontraron ${snapshots.length} respaldo(s) en tu navegador.`);
    }
  };

  useEffect(() => {
    scanBrowserStorage();
  }, []);

  const restoreSnapshot = (snap) => {
    setAppData(snap.data);
    showToast(
      `Restaurado: ${snap.storiesCount} historia(s) y ${snap.charsCount} personaje(s).`
    );
  };

  const handleDownloadBackup = () => {
    const backupPayload = {
      ...appData,
      exportedAt: new Date().toISOString(),
      appVersion: "Nyxia_Studio_v2"
    };
    const blob = new Blob([JSON.stringify(backupPayload, null, 2)], {
      type: "application/json"
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `Nyxia_Historias_Respaldo_${dateStr}.json`;
    a.click();
    URL.revokeObjectURL(url);

    setAppData((prev) => ({
      ...prev,
      cloudConfig: {
        ...prev.cloudConfig,
        lastBackupAt: new Date().toISOString()
      }
    }));
    setDriveStatus("Archivo descargado. Súbelo a tu carpeta de Google Drive.");
    showToast("Respaldo descargado para guardar en Google Drive.");
  };

  const handleImportBackup = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        const migrated = migrateAndNormalizeState(parsed);
        setAppData(migrated);
        setDriveStatus(`Respaldo "${file.name}" restaurado correctamente.`);
        showToast("Tus historias y personajes fueron restaurados.");
      } catch (err) {
        showToast("El archivo no es un respaldo válido de Nyxia.");
      }
    };
    reader.readAsText(file);
  };

  const totalMessages = appData.stories.reduce(
    (sum, s) => sum + (s.messages?.length || 0),
    0
  );

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="bg-[#28242e] rounded-[30px] p-6 border border-white/[0.06]">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-sky-500/15 text-sky-300 flex items-center justify-center">
              <Cloud className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">Nube & Respaldo Google Drive</h2>
              <p className="text-xs text-gray-400">
                Estado de persistencia: <span className="text-emerald-300 font-semibold">{saveStatus}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              onClick={handleDownloadBackup}
              className="bg-white text-[#1f1c24] hover:bg-gray-100 font-bold text-xs px-4 py-2.5 rounded-full flex items-center gap-2 shadow transition"
            >
              <Download className="w-4 h-4" />
              <span>Descargar para Google Drive</span>
            </button>

            <label className="cursor-pointer bg-[#1f1c24] hover:bg-white/10 text-white font-semibold text-xs px-4 py-2.5 rounded-full border border-white/15 flex items-center gap-2 transition">
              <Upload className="w-4 h-4" />
              <span>Cargar desde Google Drive</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleImportBackup}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {/* Resumen de datos actuales */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          <div className="bg-[#1f1c24] rounded-2xl p-3.5 border border-white/5">
            <p className="text-[11px] text-gray-400">Personajes</p>
            <p className="text-xl font-extrabold text-white mt-0.5">{appData.characters.length}</p>
          </div>
          <div className="bg-[#1f1c24] rounded-2xl p-3.5 border border-white/5">
            <p className="text-[11px] text-gray-400">Historias</p>
            <p className="text-xl font-extrabold text-white mt-0.5">{appData.stories.length}</p>
          </div>
          <div className="bg-[#1f1c24] rounded-2xl p-3.5 border border-white/5">
            <p className="text-[11px] text-gray-400">Turnos de Rol</p>
            <p className="text-xl font-extrabold text-white mt-0.5">{totalMessages}</p>
          </div>
          <div className="bg-[#1f1c24] rounded-2xl p-3.5 border border-white/5">
            <p className="text-[11px] text-gray-400">Grupos Celular</p>
            <p className="text-xl font-extrabold text-white mt-0.5">
              {(appData.phoneData.groups || []).length}
            </p>
          </div>
        </div>

        <p className="text-xs text-gray-300 bg-[#1f1c24]/70 px-4 py-2.5 rounded-2xl border border-white/5">
          {driveStatus}
          {appData.cloudConfig?.lastBackupAt &&
            ` • Última descarga: ${new Date(appData.cloudConfig.lastBackupAt).toLocaleString("es-AR")}`}
        </p>
      </div>

      {/* INSPECTOR Y RECUPERADOR DE DATOS GUARDADOS EN EL NAVEGADOR */}
      <div className="bg-[#28242e] rounded-[30px] p-6 border border-white/[0.06] space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Database className="w-5 h-5 text-purple-300" />
            <div>
              <h3 className="text-base font-bold text-white">
                Recuperar Datos Guardados en el Navegador
              </h3>
              <p className="text-xs text-gray-400">
                Inspecta las sesiones guardadas localmente para restaurar cualquier historia o personaje anterior.
              </p>
            </div>
          </div>
          <button
            onClick={scanBrowserStorage}
            className="text-xs bg-[#1f1c24] hover:bg-white/10 text-purple-200 px-3.5 py-2 rounded-full border border-white/10 flex items-center gap-1.5"
          >
            <History className="w-3.5 h-3.5" />
            <span>Re-escanear</span>
          </button>
        </div>

        <div className="space-y-2.5">
          {foundSnapshots.map((snap) => (
            <div
              key={snap.key}
              className="bg-[#1f1c24] border border-white/10 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <p className="text-xs font-bold text-white flex items-center gap-2">
                  <span>Protagonista: {snap.protagName}</span>
                  <span className="text-[10px] font-mono text-gray-400 bg-white/5 px-2 py-0.5 rounded">
                    {snap.key}
                  </span>
                </p>
                <p className="text-[11px] text-gray-400 mt-1">
                  {snap.storiesCount} historia(s) • {snap.messagesCount} mensaje(s) de rol •{" "}
                  {snap.charsCount} personaje(s) • {snap.groupsCount} grupo(s)
                </p>
              </div>

              <button
                onClick={() => restoreSnapshot(snap)}
                className="bg-purple-500 hover:bg-purple-400 text-white text-xs font-bold px-4 py-2 rounded-full transition"
              >
                Restaurar esta sesión
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// VISTA 5: AJUSTES DE AUTORA
// ============================================================================
function AuthorSettingsView({ appData, setAppData, onOpenModal, showToast }) {
  const [confirmReset, setConfirmReset] = useState(false);

  const handleResetAll = () => {
    setAppData(INITIAL_STATE);
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(`${STORAGE_KEY}_mirror`);
    setConfirmReset(false);
    showToast("Estudio reiniciado desde cero.");
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="bg-[#28242e] rounded-[30px] p-6 border border-white/[0.06] flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <img
            src={
              appData.protagonist?.avatar ||
              getFallbackAvatar(
                appData.protagonist?.name || "TÚ",
                appData.protagonist?.gender || "Chica"
              )
            }
            alt="Protagonista"
            className="w-16 h-16 rounded-2xl object-cover ring-2 ring-white/20"
          />
          <div>
            <span className="text-[10px] uppercase tracking-wider font-bold text-purple-300">
              Perfil de Protagonista
            </span>
            <h2 className="text-lg font-bold text-white">
              {appData.protagonist?.name || "Sin protagonista configurado"}
            </h2>
            <p className="text-xs text-gray-400">
              {appData.protagonist
                ? `${appData.protagonist.gender} • ${appData.protagonist.handle || "@protagonista"}`
                : "Crea tu personaje principal para rolear y usar su celular"}
            </p>
          </div>
        </div>

        <button
          onClick={() => onOpenModal("protagonist", appData.protagonist)}
          className="bg-white text-[#1f1c24] font-bold text-xs px-5 py-2.5 rounded-full shadow"
        >
          {appData.protagonist ? "Editar Protagonista" : "Crear Protagonista"}
        </button>
      </div>

      <div className="bg-[#28242e] rounded-[30px] p-6 border border-red-500/20 space-y-3">
        <div className="flex items-center gap-2 text-red-300">
          <ShieldAlert className="w-5 h-5" />
          <h3 className="text-sm font-bold">Zona de Reinicio Total</h3>
        </div>
        <p className="text-xs text-gray-400">
          Si deseas empezar un universo completamente nuevo desde cero, primero descarga tu respaldo en la pestaña Nube.
        </p>

        {!confirmReset ? (
          <button
            onClick={() => setConfirmReset(true)}
            className="bg-red-500/20 hover:bg-red-500/30 text-red-200 text-xs font-bold px-4 py-2 rounded-full border border-red-500/30"
          >
            Borrar todo y empezar desde 0
          </button>
        ) : (
          <div className="flex items-center gap-2 pt-1">
            <button
              onClick={handleResetAll}
              className="bg-red-500 text-white text-xs font-bold px-4 py-2 rounded-full"
            >
              Sí, borrar todo definitivamente
            </button>
            <button
              onClick={() => setConfirmReset(false)}
              className="bg-white/10 text-gray-300 text-xs px-4 py-2 rounded-full"
            >
              Cancelar
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// MODAL DE PROTAGONISTA
// ============================================================================
function ProtagonistModal({ initialData, onClose, onSave }) {
  const [name, setName] = useState(initialData?.name || "");
  const [handle, setHandle] = useState(initialData?.handle || "");
  const [gender, setGender] = useState(initialData?.gender || "Chica");
  const [avatar, setAvatar] = useState(initialData?.avatar || "");
  const [personality, setPersonality] = useState(initialData?.personality || "");

  const handleImageUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setAvatar(reader.result);
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      name: name.trim(),
      handle: handle.trim() || `@${name.trim().toLowerCase().replace(/\s+/g, "_")}`,
      gender,
      avatar,
      personality: personality.trim()
    });
  };

  return (
    <ModalWrapper
      title={initialData ? "Editar tu Protagonista" : "Crear tu Protagonista"}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center gap-4">
          <img
            src={avatar || getFallbackAvatar(name || "TÚ", gender)}
            alt="Protagonista"
            className="w-16 h-16 rounded-2xl object-cover ring-2 ring-white/20"
          />
          <div className="flex-1 space-y-1.5">
            <label className="inline-flex items-center gap-1.5 bg-white/10 hover:bg-white/15 text-white text-xs font-semibold px-3 py-1.5 rounded-full cursor-pointer">
              <Camera className="w-3.5 h-3.5" />
              <span>Subir tu foto</span>
              <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
            </label>
            <input
              type="text"
              value={avatar}
              onChange={(e) => setAvatar(e.target.value)}
              placeholder="O pega URL de imagen..."
              className="w-full bg-[#1f1c24] text-xs text-white px-3 py-1.5 rounded-xl border border-white/10"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-gray-300 font-semibold block mb-1">Tu Nombre *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Tu nombre en la historia..."
              className="w-full bg-[#1f1c24] text-sm text-white px-3.5 py-2.5 rounded-xl border border-white/10 focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs text-gray-300 font-semibold block mb-1">Tu Género *</label>
            <select
              value={gender}
              onChange={(e) => setGender(e.target.value)}
              className="w-full bg-[#1f1c24] text-sm text-white px-3.5 py-2.5 rounded-xl border border-white/10 focus:outline-none"
            >
              <option value="Chica">Chica (Femenino)</option>
              <option value="Chico">Chico (Masculino)</option>
              <option value="No binario">No binario / Otro</option>
            </select>
          </div>
        </div>

        <div>
          <label className="text-xs text-gray-300 font-semibold block mb-1">
            @Usuario en Pulso
          </label>
          <input
            type="text"
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="@tu_usuario"
            className="w-full bg-[#1f1c24] text-xs text-white px-3.5 py-2.5 rounded-xl border border-white/10"
          />
        </div>

        <div>
          <label className="text-xs text-gray-300 font-semibold block mb-1">
            Descripción / Cómo te ven los personajes
          </label>
          <textarea
            value={personality}
            onChange={(e) => setPersonality(e.target.value)}
            rows={3}
            placeholder="Rasgos físicos, carácter o datos clave de tu protagonista..."
            className="w-full bg-[#1f1c24] text-xs text-white px-3.5 py-2.5 rounded-xl border border-white/10 focus:outline-none resize-none"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full text-xs text-gray-400 hover:text-white"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="bg-white text-[#1f1c24] font-bold text-xs px-6 py-2.5 rounded-full shadow"
          >
            Guardar Protagonista
          </button>
        </div>
      </form>
    </ModalWrapper>
  );
}

// ============================================================================
// MODAL DE CREACIÓN Y EDICIÓN DE GRUPOS EN MENSAJERÍA
// ============================================================================
function GroupChatModal({ initialData, characters, protagonist, onClose, onSave }) {
  const [name, setName] = useState(initialData?.name || "");
  const [topic, setTopic] = useState(initialData?.topic || "");
  const [memberIds, setMemberIds] = useState(() => {
    if (initialData?.memberIds) return initialData.memberIds;
    return ["protagonist", ...characters.map((c) => c.id)];
  });

  const toggleMember = (id) => {
    setMemberIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      id: initialData?.id,
      name: name.trim(),
      topic: topic.trim() || "Charla entre amigos",
      memberIds
    });
  };

  return (
    <ModalWrapper
      title={initialData ? `Editar Grupo "${initialData.name}"` : "Crear Nuevo Grupo en Mensajería"}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="text-xs text-gray-300 font-semibold block mb-1">
            Nombre del Grupo *
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej: Los de siempre, Plan del viernes, Secretos..."
            className="w-full bg-[#1f1c24] text-sm text-white px-3.5 py-2.5 rounded-xl border border-white/10 focus:outline-none"
          />
        </div>

        <div>
          <label className="text-xs text-gray-300 font-semibold block mb-1">
            Tema o Propósito del Grupo *
          </label>
          <textarea
            required
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            rows={2}
            placeholder="Ej: Grupo de amigos para organizar la salida de hoy y chismear sobre lo que pasó ayer..."
            className="w-full bg-[#1f1c24] text-xs text-white px-3.5 py-2.5 rounded-xl border border-white/10 focus:outline-none resize-none"
          />
        </div>

        <div>
          <label className="text-xs text-gray-300 font-semibold block mb-2">
            Miembros del Grupo ({memberIds.length} seleccionados):
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
            <button
              type="button"
              onClick={() => toggleMember("protagonist")}
              className={`p-2.5 rounded-2xl flex items-center gap-2.5 border text-left transition ${
                memberIds.includes("protagonist")
                  ? "bg-emerald-500 text-white border-emerald-400 font-bold"
                  : "bg-[#1f1c24] text-gray-300 border-white/10"
              }`}
            >
              <img
                src={protagonist.avatar || getFallbackAvatar(protagonist.name, protagonist.gender)}
                alt={protagonist.name}
                className="w-8 h-8 rounded-full object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs truncate">{protagonist.name} (Tú)</p>
                <p className="text-[10px] opacity-80">Protagonista</p>
              </div>
              {memberIds.includes("protagonist") && <Check className="w-4 h-4 shrink-0" />}
            </button>

            {characters.map((c) => {
              const active = memberIds.includes(c.id);
              return (
                <button
                  type="button"
                  key={c.id}
                  onClick={() => toggleMember(c.id)}
                  className={`p-2.5 rounded-2xl flex items-center gap-2.5 border text-left transition ${
                    active
                      ? "bg-white text-[#1f1c24] border-white font-bold"
                      : "bg-[#1f1c24] text-gray-300 border-white/10 hover:border-white/25"
                  }`}
                >
                  <img
                    src={c.avatar || getFallbackAvatar(c.name, c.gender)}
                    alt={c.name}
                    className="w-8 h-8 rounded-full object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs truncate">{c.name}</p>
                    <p className={`text-[10px] ${active ? "text-gray-600" : "text-gray-400"}`}>
                      {c.gender} • {c.role || "Personaje"}
                    </p>
                  </div>
                  {active && <Check className="w-4 h-4 shrink-0" />}
                </button>
              );
            })}
          </div>
          <p className="text-[10px] text-gray-400 mt-1.5">
            Consejo: Si no incluyes a tu protagonista, crearás un grupo secreto entre los personajes que podrás espiar cambiando de celular.
          </p>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full text-xs text-gray-400 hover:text-white"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="bg-white text-[#1f1c24] font-bold text-xs px-6 py-2.5 rounded-full shadow"
          >
            {initialData ? "Guardar Grupo" : "Crear Grupo"}
          </button>
        </div>
      </form>
    </ModalWrapper>
  );
}

// ============================================================================
// MODAL DE CREACIÓN Y EDICIÓN DE PERSONAJES
// ============================================================================
function CharacterModal({ initialData, onClose, onSave }) {
  const [name, setName] = useState(initialData?.name || "");
  const [handle, setHandle] = useState(initialData?.handle || "");
  const [gender, setGender] = useState(initialData?.gender || "Chico");
  const [role, setRole] = useState(initialData?.role || "");
  const [avatar, setAvatar] = useState(initialData?.avatar || "");
  const [personality, setPersonality] = useState(initialData?.personality || "");
  const [lore, setLore] = useState(initialData?.lore || "");

  const handleImageUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setAvatar(reader.result);
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      id: initialData?.id || generateId("char"),
      name: name.trim(),
      handle: handle.trim() || `@${name.trim().toLowerCase().replace(/\s+/g, "_")}`,
      gender,
      role: role.trim() || "Personaje",
      avatar,
      personality: personality.trim(),
      lore: lore.trim()
    });
  };

  return (
    <ModalWrapper
      title={initialData ? `Modificar a ${initialData.name}` : "Crear Nuevo Personaje desde Cero"}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center gap-4">
          <img
            src={avatar || getFallbackAvatar(name || "P", gender)}
            alt="Preview"
            className="w-16 h-16 rounded-2xl object-cover ring-2 ring-white/20"
          />
          <div className="flex-1 space-y-1.5">
            <label className="inline-flex items-center gap-1.5 bg-white/10 hover:bg-white/15 text-white text-xs font-semibold px-3 py-1.5 rounded-full cursor-pointer">
              <Camera className="w-3.5 h-3.5" />
              <span>Subir foto del personaje</span>
              <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
            </label>
            <input
              type="text"
              value={avatar}
              onChange={(e) => setAvatar(e.target.value)}
              placeholder="O pega URL de imagen..."
              className="w-full bg-[#1f1c24] text-xs text-white px-3 py-1.5 rounded-xl border border-white/10"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-gray-300 font-semibold block mb-1">Nombre *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej: Julian, Valeria..."
              className="w-full bg-[#1f1c24] text-sm text-white px-3.5 py-2.5 rounded-xl border border-white/10 focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs text-gray-300 font-semibold block mb-1">
              Género (Estricto en roleo) *
            </label>
            <select
              value={gender}
              onChange={(e) => setGender(e.target.value)}
              className="w-full bg-[#1f1c24] text-sm text-white px-3.5 py-2.5 rounded-xl border border-white/10 focus:outline-none"
            >
              <option value="Chica">Chica (Femenino)</option>
              <option value="Chico">Chico (Masculino)</option>
              <option value="No binario">No binario / Otro</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-gray-300 font-semibold block mb-1">Rol o Arquetipo</label>
            <input
              type="text"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="Ej: Rival, Mejor amigo, Heredero..."
              className="w-full bg-[#1f1c24] text-xs text-white px-3.5 py-2.5 rounded-xl border border-white/10"
            />
          </div>
          <div>
            <label className="text-xs text-gray-300 font-semibold block mb-1">
              @Usuario en Pulso
            </label>
            <input
              type="text"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder="@usuario"
              className="w-full bg-[#1f1c24] text-xs text-white px-3.5 py-2.5 rounded-xl border border-white/10"
            />
          </div>
        </div>

        <div>
          <label className="text-xs text-gray-300 font-semibold block mb-1">
            Personalidad, Forma de Hablar y Reglas del Papel *
          </label>
          <textarea
            required
            value={personality}
            onChange={(e) => setPersonality(e.target.value)}
            rows={3}
            placeholder="Describe con detalle cómo actúa, cómo habla, si es sarcástico/a, frío/a, intenso/a, impulsivo/a. Seguirá esto al pie de la letra."
            className="w-full bg-[#1f1c24] text-xs text-white px-3.5 py-2.5 rounded-xl border border-white/10 focus:outline-none resize-none"
          />
        </div>

        <div>
          <label className="text-xs text-gray-300 font-semibold block mb-1">
            Historia, Secretos y Relación con la Protagonista
          </label>
          <textarea
            value={lore}
            onChange={(e) => setLore(e.target.value)}
            rows={2}
            placeholder="Trasfondo, qué oculta, qué siente o qué objetivos tiene..."
            className="w-full bg-[#1f1c24] text-xs text-white px-3.5 py-2.5 rounded-xl border border-white/10 focus:outline-none resize-none"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full text-xs text-gray-400 hover:text-white"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="bg-white text-[#1f1c24] font-bold text-xs px-6 py-2.5 rounded-full shadow"
          >
            Guardar Personaje
          </button>
        </div>
      </form>
    </ModalWrapper>
  );
}

// ============================================================================
// MODAL DE CREACIÓN Y EDICIÓN DE HISTORIAS
// ============================================================================
function StoryModal({ initialData, characters, onClose, onSave }) {
  const isEditing = Boolean(initialData?.id);
  const [title, setTitle] = useState(initialData?.title || "");
  const [premise, setPremise] = useState(initialData?.premise || "");
  const [initialMemory, setInitialMemory] = useState("");
  const [selectedIds, setSelectedIds] = useState(() => {
    if (initialData?.characterIds) return initialData.characterIds;
    if (initialData?.preselectedCharId) return [initialData.preselectedCharId];
    return characters.map((c) => c.id);
  });

  const toggleChar = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    onSave({
      id: initialData?.id,
      title: title.trim(),
      premise: premise.trim(),
      characterIds: selectedIds,
      initialMemory: initialMemory.trim()
    });
  };

  return (
    <ModalWrapper
      title={isEditing ? "Editar Historia y Elenco" : "Crear Nueva Historia Multi-Personaje"}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="text-xs text-gray-300 font-semibold block mb-1">
            Título de la Historia *
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ej: Secretos de Medianoche"
            className="w-full bg-[#1f1c24] text-sm text-white px-3.5 py-2.5 rounded-xl border border-white/10 focus:outline-none"
          />
        </div>

        <div>
          <label className="text-xs text-gray-300 font-semibold block mb-1">
            Trama, Reglas del Mundo y Contexto (Sin escenario fijo)
          </label>
          <textarea
            value={premise}
            onChange={(e) => setPremise(e.target.value)}
            rows={3}
            placeholder="Define de qué trata la historia y la relación entre los personajes. El lugar exacto de cada escena lo irás poniendo tú mientras roleas."
            className="w-full bg-[#1f1c24] text-xs text-white px-3.5 py-2.5 rounded-xl border border-white/10 focus:outline-none resize-none"
          />
        </div>

        {!isEditing && (
          <div>
            <label className="text-xs text-gray-300 font-semibold block mb-1">
              Primer Recuerdo Clave (Opcional)
            </label>
            <input
              type="text"
              value={initialMemory}
              onChange={(e) => setInitialMemory(e.target.value)}
              placeholder="Ej: Todos hicieron un pacto de silencio el verano pasado..."
              className="w-full bg-[#1f1c24] text-xs text-white px-3.5 py-2 rounded-xl border border-white/10"
            />
          </div>
        )}

        <div>
          <label className="text-xs text-gray-300 font-semibold block mb-2">
            Personajes que participan simultáneamente ({selectedIds.length} seleccionados):
          </label>
          {characters.length === 0 ? (
            <p className="text-xs text-amber-300/90 bg-amber-500/10 p-3 rounded-xl">
              Aún no has creado personajes. Puedes guardar la historia ahora y añadir personajes luego.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
              {characters.map((c) => {
                const active = selectedIds.includes(c.id);
                return (
                  <button
                    type="button"
                    key={c.id}
                    onClick={() => toggleChar(c.id)}
                    className={`p-2.5 rounded-2xl flex items-center gap-2.5 border text-left transition ${
                      active
                        ? "bg-white text-[#1f1c24] border-white font-bold"
                        : "bg-[#1f1c24] text-gray-300 border-white/10 hover:border-white/25"
                    }`}
                  >
                    <img
                      src={c.avatar || getFallbackAvatar(c.name, c.gender)}
                      alt={c.name}
                      className="w-8 h-8 rounded-full object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs truncate">{c.name}</p>
                      <p
                        className={`text-[10px] ${
                          active ? "text-gray-600" : "text-gray-400"
                        }`}
                      >
                        {c.gender} • {c.role || "Personaje"}
                      </p>
                    </div>
                    {active && <Check className="w-4 h-4 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full text-xs text-gray-400 hover:text-white"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="bg-white text-[#1f1c24] font-bold text-xs px-6 py-2.5 rounded-full shadow"
          >
            {isEditing ? "Guardar Cambios" : "Crear Historia"}
          </button>
        </div>
      </form>
    </ModalWrapper>
  );
}

function ModalWrapper({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-[#28242e] border border-white/15 rounded-[30px] w-full max-w-lg p-6 shadow-2xl my-auto">
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-white/10">
          <h3 className="text-base font-bold text-white">{title}</h3>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 text-gray-300 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}