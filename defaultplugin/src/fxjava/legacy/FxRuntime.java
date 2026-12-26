package vmrm.fx;

import com.google.gson.JsonElement;
import com.google.gson.JsonParser;
import com.google.gson.stream.JsonReader;
import net.minecraft.client.Minecraft;
import net.minecraft.client.resources.IResourceManager;
import net.minecraft.client.renderer.texture.TextureAtlasSprite;
import net.minecraft.client.renderer.texture.TextureMap;
import net.minecraft.entity.Entity;
import net.minecraft.util.ResourceLocation;
import net.minecraft.world.World;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
//#if mc >= 1.12
import net.minecraft.util.SoundCategory;
import net.minecraft.util.SoundEvent;
//#endif

import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

public final class FxRuntime {
    public static final Logger LOGGER = LogManager.getLogger("vmrm-fx");
    public static final String FOLDER = "particle_effects";
    private static World lastLevel;
    private static final Map<String, String> TEXTURES = new LinkedHashMap<>();
    private static final Map<String, TextureAtlasSprite> SPRITES = new ConcurrentHashMap<>();
    private static final Map<String, FxDef> DEFS = new ConcurrentHashMap<>();
    private static final Set<String> MISSING = ConcurrentHashMap.newKeySet();
    private static final Set<String> NAMESPACES = ConcurrentHashMap.newKeySet();
    private static final Set<String> WARNED = ConcurrentHashMap.newKeySet();

    private FxRuntime() {
    }

    public static void effect(String id, String texture) {
        TEXTURES.put(id, texture);
        int colon = id.indexOf(':');
        if (colon > 0) NAMESPACES.add(id.substring(0, colon));
    }

    public static void stitch(TextureMap map) {
        if (!FxSprites.blocks(map)) return;
        SPRITES.clear();
        for (Map.Entry<String, String> e : TEXTURES.entrySet()) {
            if (e.getValue() != null) SPRITES.put(e.getKey(), FxSprites.register(map, e.getValue()));
        }
    }

    public static void clear() {
        DEFS.clear();
        MISSING.clear();
        WARNED.clear();
    }

    public static int liveParticles() {
        return FxCore.live();
    }

    public static FxEffect spawn(World level, String id, double x, double y, double z) {
        FxEffect e = create(level, id, x, y, z, null);
        if (e != null) Minecraft.getMinecraft().effectRenderer.addEffect(e);
        return e;
    }

    public static FxEffect spawnOn(Entity entity, String id) {
//#if mc >= 1.12
        World level = Minecraft.getMinecraft().world;
//#else
        World level = Minecraft.getMinecraft().theWorld;
//#endif
        if (level == null) return null;
        FxEffect e = create(level, id, entity.posX, entity.posY, entity.posZ, entity);
        if (e != null) Minecraft.getMinecraft().effectRenderer.addEffect(e);
        return e;
    }

    public static void stop(FxEffect emitter) {
        if (emitter != null) emitter.core.stop();
    }

    private static void track(World level) {
        if (level != lastLevel) {
            lastLevel = level;
            FxCore.total = 0;
            FxCore.emitters = 0;
        }
    }

    private static FxEffect create(World level, String id, double x, double y, double z, Entity entity) {
        FxDef d = def(id, null);
        if (d == null) return null;
        track(level);
        if (FxCore.full()) return null;
        FxCore.Bound bound = entity != null ? FxEffect.bound(entity) : null;
        double yaw = bound != null ? -bound.yaw() : 0;
        FxEffect e = new FxEffect(level, d, x, y, z, null, false, yaw);
        if (bound != null) e.core.bind(bound);
        e.core.start(null);
        return e;
    }

    static FxEffect spawnChild(World level, FxDef d, double[] pos, FxCore parent, JsonElement pre, boolean single, double yaw) {
        track(level);
        if (FxCore.full()) return null;
        FxEffect e = new FxEffect(level, d, pos[0], pos[1], pos[2], parent, single, yaw);
        e.core.start(pre);
        Minecraft.getMinecraft().effectRenderer.addEffect(e);
        return e;
    }

    static TextureAtlasSprite sprite(String id) {
        return SPRITES.get(id);
    }

    public static FxDef def(String id, String from) {
        FxDef d = load(id);
        if (d != null) return d;
        int colon = id.indexOf(':');
        String path = colon >= 0 ? id.substring(colon + 1) : id;
        if (from != null && from.indexOf(':') > 0) {
            d = load(from.substring(0, from.indexOf(':')) + ":" + path);
            if (d != null) return d;
        }
        for (String ns : NAMESPACES) {
            d = load(ns + ":" + path);
            if (d != null) return d;
        }
        if (WARNED.add(id)) LOGGER.warn("Particle effect {} was not found", id);
        return null;
    }

    private static FxDef load(String id) {
        if (MISSING.contains(id)) return null;
        FxDef d = DEFS.get(id);
        if (d != null) return d;
        d = read(id);
        if (d == null) MISSING.add(id);
        else DEFS.put(id, d);
        return d;
    }

    private static FxDef read(String id) {
        int colon = id.indexOf(':');
        if (colon <= 0) return null;
        ResourceLocation file = new ResourceLocation(id.substring(0, colon), FOLDER + "/" + id.substring(colon + 1) + ".json");
        IResourceManager manager = Minecraft.getMinecraft().getResourceManager();
        InputStream in;
        try {
            in = manager.getResource(file).getInputStream();
        } catch (Exception e) {
            return null;
        }
        try (Reader reader = new InputStreamReader(in, StandardCharsets.UTF_8)) {
            JsonReader json = new JsonReader(reader);
            json.setLenient(true);
            JsonElement root = new JsonParser().parse(json);
            if (!root.isJsonObject()) return null;
            return new FxDef(id, root.getAsJsonObject());
        } catch (Exception e) {
            LOGGER.error("Could not read particle effect {}", file, e);
            return null;
        }
    }

    static void sound(World level, FxDef def, String name, double[] pos) {
        String mapped = def.sounds.containsKey(name) ? def.sounds.get(name) : name;
        if (mapped.isEmpty()) return;
//#if mc >= 1.12
        SoundEvent event = SoundEvent.REGISTRY.getObject(new ResourceLocation(mapped));
        if (event == null) return;
        level.playSound(pos[0], pos[1], pos[2], event, SoundCategory.AMBIENT, 1.0F, 1.0F, false);
//#else
        level.playSound(pos[0], pos[1], pos[2], mapped, 1.0F, 1.0F, false);
//#endif
    }
}
