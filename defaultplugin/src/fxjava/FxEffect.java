package vmrm.fx;

import com.google.gson.JsonElement;
//#if mc < 1.21.11
import com.mojang.blaze3d.vertex.VertexConsumer;
//#endif
import net.minecraft.client.Camera;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.particle.Particle;
import net.minecraft.client.particle.ParticleRenderType;
//#if mc >= 26.2
import net.minecraft.util.LightCoordsUtil;
//#else
import net.minecraft.client.renderer.LevelRenderer;
//#endif
import net.minecraft.client.renderer.texture.TextureAtlasSprite;
import net.minecraft.core.BlockPos;
//#if mc >= 1.19.3
import net.minecraft.core.registries.BuiltInRegistries;
//#else
import net.minecraft.core.Registry;
//#endif
import net.minecraft.world.entity.Entity;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.Vec3;
//#if mc >= 1.21.11
import org.joml.Vector3fc;
//#elif mc >= 1.19.3
import org.joml.Vector3f;
//#else
import com.mojang.math.Vector3f;
//#endif
//#if mc < 1.18
import net.minecraft.util.RewindableStream;
import net.minecraft.world.phys.shapes.CollisionContext;
import java.util.stream.Stream;
//#else
import java.util.Collections;
//#endif

public class FxEffect extends Particle implements FxCore.Host {
    final FxCore core;

    FxEffect(ClientLevel level, FxDef def, double x, double y, double z, FxCore parent, boolean single, double yaw) {
        super(level, x, y, z);
        this.hasPhysics = false;
        this.gravity = 0;
        this.lifetime = Integer.MAX_VALUE;
        this.core = new FxCore(this, def, x, y, z, parent, single, yaw);
    }

//#if mc >= 1.21.11
    @Override
    public ParticleRenderType getGroup() {
        return FxRenderTypes.GROUP;
    }
//#else
    @Override
    public ParticleRenderType getRenderType() {
        return ParticleRenderType.CUSTOM;
    }
//#endif
//#if api == forge && mc >= 1.17 && mc < 1.21.11

    @Override
    public boolean shouldCull() {
        return false;
    }
//#elif api == neoforge && mc < 1.21.11

    @Override
    public AABB getRenderBoundingBox(float partialTicks) {
        return AABB.INFINITE;
    }
//#endif

    @Override
    public void remove() {
        core.remove();
        super.remove();
    }

    @Override
    public void tick() {
        core.tick();
        setPos(core.x, core.y, core.z);
        if (!core.alive()) remove();
    }

    void emit(FxCore.Sink sink, Camera camera, float pt) {
//#if mc >= 1.21.11
        Vec3 cam = camera.position();
        Vector3fc l = camera.leftVector(), u = camera.upVector();
//#elif mc >= 1.18
        Vec3 cam = camera.getPosition();
        Vector3f l = camera.getLeftVector(), u = camera.getUpVector();
//#else
        Vec3 cam = camera.getPosition();
        Vector3f l = new Vector3f(1, 0, 0), u = new Vector3f(0, 1, 0);
        l.transform(camera.rotation());
        u.transform(camera.rotation());
//#endif
        TextureAtlasSprite sprite = FxRuntime.sprite(core.def.id);
        core.render(sink, cam.x, cam.y, cam.z, new double[]{-l.x(), -l.y(), -l.z()}, new double[]{u.x(), u.y(), u.z()},
                sprite.getU0(), sprite.getU1(), sprite.getV0(), sprite.getV1(), pt);
    }
//#if mc < 1.21.11

    @Override
    public void render(VertexConsumer buf, Camera camera, float pt) {
        VertexConsumer out = FxRenderTypes.begin(core.def.material);
//#if mc >= 1.21
        emit((x, y, z, tu, tv, r, g, b, a, light) -> out.addVertex((float) x, (float) y, (float) z).setUv(tu, tv).setColor(r, g, b, a).setLight(light), camera, pt);
//#else
        emit((x, y, z, tu, tv, r, g, b, a, light) -> out.vertex(x, y, z).uv(tu, tv).color(r, g, b, a).uv2(light).endVertex(), camera, pt);
//#endif
        FxRenderTypes.end(out);
    }
//#endif

    private static BlockPos pos(double x, double y, double z) {
        return new BlockPos((int) Math.floor(x), (int) Math.floor(y), (int) Math.floor(z));
    }

    @Override
    public double[] collide(double x0, double y0, double z0, double x1, double y1, double z1, double dx, double dy, double dz) {
//#if mc >= 1.18
        Vec3 got = Entity.collideBoundingBox((Entity) null, new Vec3(dx, dy, dz), new AABB(x0, y0, z0, x1, y1, z1), level, Collections.emptyList());
//#else
        Vec3 got = Entity.collideBoundingBoxHeuristically(null, new Vec3(dx, dy, dz), new AABB(x0, y0, z0, x1, y1, z1), level, CollisionContext.empty(), new RewindableStream<>(Stream.empty()));
//#endif
        return new double[]{got.x, got.y, got.z};
    }

    @Override
    public String block(double x, double y, double z) {
//#if mc >= 1.19.3
        return BuiltInRegistries.BLOCK.getKey(level.getBlockState(pos(x, y, z)).getBlock()).toString();
//#else
        return Registry.BLOCK.getKey(level.getBlockState(pos(x, y, z)).getBlock()).toString();
//#endif
    }

    @Override
    public int light(double x, double y, double z) {
        BlockPos bp = pos(x, y, z);
//#if mc >= 26.2
        return level.hasChunkAt(bp) ? LightCoordsUtil.getLightCoords(level, bp) : 0;
//#elif mc >= 26.1
        return level.hasChunkAt(bp) ? LevelRenderer.getLightCoords(level, bp) : 0;
//#else
        return level.hasChunkAt(bp) ? LevelRenderer.getLightColor(level, bp) : 0;
//#endif
    }

    @Override
    public void sound(FxDef def, String name, double[] pos) {
        FxRuntime.sound(level, def, name, pos);
    }

    @Override
    public FxDef def(String id, String from) {
        return FxRuntime.def(id, from);
    }

    @Override
    public FxCore child(FxDef def, double[] pos, FxCore parent, JsonElement pre, boolean single, double yaw) {
        FxEffect e = FxRuntime.spawnChild(level, def, pos, parent, pre, single, yaw);
        return e != null ? e.core : null;
    }

    @Override
    public void log(String id, String message) {
        FxRuntime.LOGGER.info("[{}] {}", id, message);
    }

    static FxCore.Bound bound(Entity entity) {
        return new FxCore.Bound() {
            @Override
            public boolean alive() {
//#if mc >= 1.17
                return !entity.isRemoved();
//#else
                return !entity.removed;
//#endif
            }

            @Override
            public double x() {
                return entity.getX();
            }

            @Override
            public double y() {
                return entity.getY();
            }

            @Override
            public double z() {
                return entity.getZ();
            }

            @Override
            public double yaw() {
//#if mc >= 1.17
                return entity.getYRot();
//#else
                return entity.yRot;
//#endif
            }

            @Override
            public double[] box() {
                AABB b = entity.getBoundingBox();
                return new double[]{b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ};
            }
        };
    }
}
