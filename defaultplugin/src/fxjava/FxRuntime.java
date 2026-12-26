package vmrm.fx;

import com.google.gson.JsonElement;
import com.google.gson.JsonParser;
import com.google.gson.stream.JsonReader;
//#if mc >= 1.18
import com.mojang.logging.LogUtils;
import org.slf4j.Logger;
//#else
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
//#endif
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.particle.ParticleProvider;
import net.minecraft.client.particle.SpriteSet;
import net.minecraft.client.renderer.texture.MissingTextureAtlasSprite;
//#if mc >= 1.21.11
import net.minecraft.data.AtlasIds;
//#else
import net.minecraft.client.renderer.texture.TextureAtlas;
//#endif
import net.minecraft.client.renderer.texture.TextureAtlasSprite;
import net.minecraft.core.particles.SimpleParticleType;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.packs.resources.Resource;
//#if mc < 1.19
import net.minecraft.server.packs.resources.ResourceManager;
//#endif
import net.minecraft.sounds.SoundEvent;
import net.minecraft.sounds.SoundSource;
import net.minecraft.world.entity.Entity;

//#if mc < 1.19
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
//#endif
import java.io.Reader;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

public final class FxRuntime {
//#if mc >= 1.18
    public static final Logger LOGGER = LogUtils.getLogger();
//#else
    public static final Logger LOGGER = LogManager.getLogger("vmrm-fx");
//#endif
    public static final String FOLDER = "particle_effects";
    private static ClientLevel lastLevel;
    private static final Map<String, SpriteSet> SPRITES = new ConcurrentHashMap<>();
    private static final Map<String, Optional<FxDef>> DEFS = new ConcurrentHashMap<>();
    private static final Set<String> NAMESPACES = ConcurrentHashMap.newKeySet();
    private static final Set<String> WARNED = ConcurrentHashMap.newKeySet();

    private FxRuntime() {
    }

    public static ParticleProvider<SimpleParticleType> provider(String id, SpriteSet sprites) {
        SPRITES.put(id, sprites);
        ResourceLocation rl = ResourceLocation.tryParse(id);
        if (rl != null) NAMESPACES.add(rl.getNamespace());
//#if mc >= 1.21.11
        return (type, level, x, y, z, dx, dy, dz, random) -> create(level, id, x, y, z, null);
//#else
        return (type, level, x, y, z, dx, dy, dz) -> create(level, id, x, y, z, null);
//#endif
    }

    public static void clear() {
        DEFS.clear();
        WARNED.clear();
    }

    public static int liveParticles() {
        return FxCore.live();
    }

    public static FxEffect spawn(ClientLevel level, String id, double x, double y, double z) {
        FxEffect e = create(level, id, x, y, z, null);
        if (e != null) Minecraft.getInstance().particleEngine.add(e);
        return e;
    }

    public static FxEffect spawnOn(Entity entity, String id) {
        ClientLevel level = Minecraft.getInstance().level;
        if (level == null) return null;
        FxEffect e = create(level, id, entity.getX(), entity.getY(), entity.getZ(), entity);
        if (e != null) Minecraft.getInstance().particleEngine.add(e);
        return e;
    }

    public static void stop(FxEffect emitter) {
        if (emitter != null) emitter.core.stop();
    }

    private static void track(ClientLevel level) {
        if (level != lastLevel) {
            lastLevel = level;
            FxCore.total = 0;
            FxCore.emitters = 0;
        }
    }

    private static FxEffect create(ClientLevel level, String id, double x, double y, double z, Entity entity) {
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

    static FxEffect spawnChild(ClientLevel level, FxDef d, double[] pos, FxCore parent, JsonElement pre, boolean single, double yaw) {
        track(level);
        if (FxCore.full()) return null;
        FxEffect e = new FxEffect(level, d, pos[0], pos[1], pos[2], parent, single, yaw);
        e.core.start(pre);
        Minecraft.getInstance().particleEngine.add(e);
        return e;
    }

    static TextureAtlasSprite sprite(String id) {
        SpriteSet set = SPRITES.get(id);
        if (set != null) return set.get(0, 1);
//#if mc >= 1.21.11
        return Minecraft.getInstance().getAtlasManager().getAtlasOrThrow(AtlasIds.PARTICLES).getSprite(MissingTextureAtlasSprite.getLocation());
//#else
        return Minecraft.getInstance().getTextureAtlas(TextureAtlas.LOCATION_PARTICLES).apply(MissingTextureAtlasSprite.getLocation());
//#endif
    }

    public static FxDef def(String id, String from) {
        FxDef d = load(id);
        if (d != null) return d;
        ResourceLocation rl = ResourceLocation.tryParse(id);
        if (rl != null) {
            ResourceLocation src = from != null ? ResourceLocation.tryParse(from) : null;
            if (src != null) {
                d = load(src.getNamespace() + ":" + rl.getPath());
                if (d != null) return d;
            }
            for (String ns : NAMESPACES) {
                d = load(ns + ":" + rl.getPath());
                if (d != null) return d;
            }
        }
        if (WARNED.add(id)) LOGGER.warn("Particle effect {} was not found", id);
        return null;
    }

    private static FxDef load(String id) {
        return DEFS.computeIfAbsent(id, k -> Optional.ofNullable(read(k))).orElse(null);
    }

    private static ResourceLocation location(String namespace, String path) {
//#if mc >= 1.21
        return ResourceLocation.fromNamespaceAndPath(namespace, path);
//#else
        return new ResourceLocation(namespace, path);
//#endif
    }

    private static FxDef read(String id) {
        ResourceLocation rl = ResourceLocation.tryParse(id);
        if (rl == null) return null;
        ResourceLocation file = location(rl.getNamespace(), FOLDER + "/" + rl.getPath() + ".json");
//#if mc >= 1.19
        Optional<Resource> res = Minecraft.getInstance().getResourceManager().getResource(file);
        if (!res.isPresent()) return null;
        try (Reader reader = res.get().openAsReader()) {
//#else
        ResourceManager manager = Minecraft.getInstance().getResourceManager();
        if (!manager.hasResource(file)) return null;
        try (Resource res = manager.getResource(file); Reader reader = new InputStreamReader(res.getInputStream(), StandardCharsets.UTF_8)) {
//#endif
            JsonReader json = new JsonReader(reader);
            json.setLenient(true);
//#if mc >= 1.18
            JsonElement root = JsonParser.parseReader(json);
//#else
            JsonElement root = new JsonParser().parse(json);
//#endif
            if (!root.isJsonObject()) return null;
            return new FxDef(id, root.getAsJsonObject());
        } catch (Exception e) {
            LOGGER.error("Could not read particle effect {}", file, e);
            return null;
        }
    }

    static void sound(ClientLevel level, FxDef def, String name, double[] pos) {
        String mapped = def.sounds.getOrDefault(name, name);
        if (mapped.isEmpty()) return;
        ResourceLocation rl = ResourceLocation.tryParse(mapped);
        if (rl == null) return;
//#if mc >= 1.19.3
        SoundEvent event = SoundEvent.createVariableRangeEvent(rl);
//#else
        SoundEvent event = new SoundEvent(rl);
//#endif
        level.playLocalSound(pos[0], pos[1], pos[2], event, SoundSource.AMBIENT, 1.0F, 1.0F, false);
    }
}
