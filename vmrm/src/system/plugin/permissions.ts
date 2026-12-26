import type { Permission } from "vmrm-sdk";

export const PERMISSION_INFO: Record<Permission, { title: string, text: string, risky?: boolean }> = {
    registerThemes: { title: "Themes", text: "Adds color themes." },
    registerProjectTypes: { title: "Project Types", text: "Adds new kinds of projects and their editors." },
    readProjects: { title: "Read Projects", text: "Knows when a project is opened or closed and reads its contents." },
    storage: { title: "Storage", text: "Saves its own settings and data inside VMRM." },
    exportFiles: { title: "Files", text: "Reads and writes files and folders on your PC that you pick or link.", risky: true },
    registerPixelTools: { title: "Paint Tools", text: "Adds painting tools." },
    registerBrushes: { title: "Brushes", text: "Adds brushes." },
    readMinecraft: { title: "Minecraft Files", text: "Reads textures and data from your Minecraft installation and mods.", risky: true },
    modrinth: { title: "Modrinth", text: "Connects to modrinth.com over the internet.", risky: true },
    registerNewItems: { title: "New Items", text: "Adds entries to the New page." },
    registerAiTools: { title: "AI Tools", text: "Gives AI assistants new tools that can act on your projects.", risky: true },
    customizeUi: { title: "UI", text: "Changes VMRM's icons and look." },
    registerAssets: { title: "Assets", text: "Lists and removes its items on the Assets page." },
    runGradle: { title: "Gradle", text: "Runs Gradle tasks (gradlew) in mod folders you linked. Those tasks run code from the mod's build files.", risky: true },
    buildVmrm: { title: "VMRM Build", text: "Builds a VMRM installer from a VMRM source folder you pick. The build runs that folder's scripts.", risky: true }
};

export function permissionInfo(p: string) {
    return PERMISSION_INFO[p as Permission] ?? { title: p, text: "Unknown permission.", risky: true };
}
