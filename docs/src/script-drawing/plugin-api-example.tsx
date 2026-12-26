import { definePlugin, type DocumentProps, type ProjectType } from "vmrm-sdk";

type Note = { id: string, title: string, text: string };
type Notes = { notes: Note[] };

const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M2 1h8l4 4v10H2zm2 5v1h8V6zm0 3v1h8V9zm0 3v1h5v-1z"/></svg>`;

function NoteEditor({ data, setData, docId }: DocumentProps<Notes>) {
    const note = data.notes.find(n => n.id === docId);
    if (!note) return null;
    return (
        <textarea value={note.text} style={{ width: "100%", height: "100%", padding: 12 }}
            onChange={e => {
                const text = e.target.value;
                setData(d => ({ notes: d.notes.map(n => n.id === docId ? { ...n, text } : n) }));
            }} />
    );
}

export const notes: ProjectType<Notes> = {
    id: "notes",
    name: "Notes",
    icon: ICON,
    create: () => ({ notes: [{ id: "first", title: "First", text: "" }] }),
    explorer: data => data.notes.map(n => ({ id: n.id, name: n.title, doc: n.id, icon: ICON })),
    describe: (data, docId) => {
        const note = data.notes.find(n => n.id === docId);
        return note ? { title: note.title, icon: ICON } : null;
    },
    Document: NoteEditor,
    initialDocs: data => data.notes.slice(0, 1).map(n => n.id),
    commands: [{
        id: "add",
        title: "Add Note",
        icon: ICON,
        menu: "File",
        shortcut: "Ctrl+Alt+N",
        run: ({ setData, open }) => {
            const id = Date.now().toString(36);
            setData(d => ({ notes: [...d.notes, { id, title: "Note " + (d.notes.length + 1), text: "" }] }));
            open(id);
        }
    }]
};

export default definePlugin({
    registerEvents(bus, api) {
        bus.on("addProjectTypes", ({ context }) => context.register(notes));
        bus.on("addThemes", ({ context }) => context.register({
            id: "dusk",
            name: "Dusk",
            properties: {
                primaryBackground: "#2a2238",
                accent: "#f0a860",
                "paint-window": "linear-gradient(160deg, #2a2238, #523044) fixed, var(--primaryBackground)"
            }
        }));
        bus.on("projectOpened", async ({ project }) => {
            if (project.type !== api.manifest.id + ":notes") return;
            const count = (await api.storage.get<number>("opened", 0) ?? 0) + 1;
            await api.storage.set("opened", count);
            api.notify(api.i18n.t("Opened {name} ({count})", { name: project.name, count }));
        });
    }
});
