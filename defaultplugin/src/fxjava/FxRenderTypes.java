package vmrm.fx;

//#if mc >= 1.21.11
import com.mojang.blaze3d.vertex.PoseStack;
import com.mojang.blaze3d.vertex.VertexConsumer;
import net.minecraft.client.Camera;
import net.minecraft.client.particle.ParticleEngine;
import net.minecraft.client.particle.ParticleGroup;
import net.minecraft.client.particle.ParticleRenderType;
import net.minecraft.client.renderer.SubmitNodeCollector;
import net.minecraft.client.renderer.culling.Frustum;
import net.minecraft.client.renderer.rendertype.RenderType;
import net.minecraft.client.renderer.rendertype.RenderTypes;
//#if mc >= 26.1
import net.minecraft.client.renderer.state.level.CameraRenderState;
import net.minecraft.client.renderer.state.level.ParticleGroupRenderState;
//#else
import net.minecraft.client.renderer.state.CameraRenderState;
import net.minecraft.client.renderer.state.ParticleGroupRenderState;
//#endif
import net.minecraft.client.renderer.texture.OverlayTexture;
import net.minecraft.client.renderer.texture.TextureAtlas;

import java.util.Arrays;

public final class FxRenderTypes {
//#if mc >= 26.2
    public static final ParticleRenderType GROUP = new ParticleRenderType("__MODID__:vmrm_fx", "VFX");
//#else
    public static final ParticleRenderType GROUP = new ParticleRenderType("__MODID__:vmrm_fx");
//#endif

    private FxRenderTypes() {
    }

    static int mode(String material) {
        if ("particles_blend".equals(material)) return 1;
        if ("particles_add".equals(material)) return 2;
        if ("particles_opaque".equals(material)) return 3;
        return 0;
    }

    static RenderType renderType(int mode) {
        if (mode == 1) return RenderTypes.entityTranslucent(TextureAtlas.LOCATION_PARTICLES);
        if (mode == 2) return RenderTypes.energySwirl(TextureAtlas.LOCATION_PARTICLES, 0, 0);
//#if mc >= 26.1
        return RenderTypes.entityCutout(TextureAtlas.LOCATION_PARTICLES);
//#else
        return RenderTypes.entityCutoutNoCull(TextureAtlas.LOCATION_PARTICLES);
//#endif
    }

    public static ParticleGroup<?> group(ParticleEngine engine) {
        return new Group(engine);
    }

    static final class Group extends ParticleGroup<FxEffect> {
        Group(ParticleEngine engine) {
            super(engine);
        }

        @Override
        public ParticleGroupRenderState extractRenderState(Frustum frustum, Camera camera, float pt) {
            Batch[] batches = new Batch[4];
            for (FxEffect p : particles) {
                int mode = mode(p.core.def.material);
                if (batches[mode] == null) batches[mode] = new Batch(mode);
                p.emit(batches[mode], camera, pt);
            }
            return new State(batches);
        }
    }

    static final class State implements ParticleGroupRenderState {
        private final Batch[] batches;

        State(Batch[] batches) {
            this.batches = batches;
        }

        @Override
        public void submit(SubmitNodeCollector collector, CameraRenderState camera) {
            for (Batch b : batches) {
                if (b == null || b.count == 0) continue;
                if (b.mode == 1 || b.mode == 2) b.sort();
                collector.submitCustomGeometry(new PoseStack(), renderType(b.mode), b::draw);
            }
        }
    }

    static final class Batch implements FxCore.Sink {
        private static final int STRIDE = 9;
        final int mode;
        int count;
        private float[] data = new float[STRIDE * 64];
        private int[] light = new int[64];

        Batch(int mode) {
            this.mode = mode;
        }

        @Override
        public void vertex(double x, double y, double z, float u, float v, float r, float g, float b, float a, int lightCoords) {
            if (count == light.length) {
                light = Arrays.copyOf(light, count * 2);
                data = Arrays.copyOf(data, count * 2 * STRIDE);
            }
            int k = count * STRIDE;
            data[k] = (float) x;
            data[k + 1] = (float) y;
            data[k + 2] = (float) z;
            data[k + 3] = u;
            data[k + 4] = v;
            if (mode == 2) {
                data[k + 5] = r * a;
                data[k + 6] = g * a;
                data[k + 7] = b * a;
                data[k + 8] = 1;
            } else {
                data[k + 5] = r;
                data[k + 6] = g;
                data[k + 7] = b;
                data[k + 8] = a;
            }
            light[count++] = lightCoords;
        }

        void sort() {
            int quads = count / 4;
            Integer[] order = new Integer[quads];
            double[] dist = new double[quads];
            for (int q = 0; q < quads; q++) {
                order[q] = q;
                double cx = 0, cy = 0, cz = 0;
                for (int i = 0; i < 4; i++) {
                    int k = (q * 4 + i) * STRIDE;
                    cx += data[k];
                    cy += data[k + 1];
                    cz += data[k + 2];
                }
                dist[q] = cx * cx + cy * cy + cz * cz;
            }
            Arrays.sort(order, (a, b) -> Double.compare(dist[b], dist[a]));
            float[] sortedData = new float[data.length];
            int[] sortedLight = new int[light.length];
            for (int q = 0; q < quads; q++) {
                int from = order[q] * 4;
                System.arraycopy(data, from * STRIDE, sortedData, q * 4 * STRIDE, 4 * STRIDE);
                System.arraycopy(light, from, sortedLight, q * 4, 4);
            }
            data = sortedData;
            light = sortedLight;
        }

        private float facing(int first) {
            int a = first * STRIDE, b = a + STRIDE, c = b + STRIDE;
            float ux = data[b] - data[a], uy = data[b + 1] - data[a + 1], uz = data[b + 2] - data[a + 2];
            float vx = data[c] - data[a], vy = data[c + 1] - data[a + 1], vz = data[c + 2] - data[a + 2];
            float nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
            return nx * data[a] + ny * data[a + 1] + nz * data[a + 2] > 0 ? -1 : 1;
        }

        void draw(PoseStack.Pose pose, VertexConsumer out) {
            float ny = 1;
            for (int i = 0; i < count; i++) {
                if (i % 4 == 0 && i + 2 < count) ny = facing(i);
                int k = i * STRIDE;
                out.addVertex(pose, data[k], data[k + 1], data[k + 2])
                        .setColor(data[k + 5], data[k + 6], data[k + 7], data[k + 8])
                        .setUv(data[k + 3], data[k + 4])
                        .setOverlay(OverlayTexture.NO_OVERLAY)
                        .setLight(light[i])
                        .setNormal(pose, 0, ny, 0);
            }
        }
    }
}
//#else
import com.mojang.blaze3d.platform.GlStateManager;
import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.vertex.BufferBuilder;
import com.mojang.blaze3d.vertex.DefaultVertexFormat;
import com.mojang.blaze3d.vertex.VertexConsumer;
//#if mc >= 1.21
import com.mojang.blaze3d.vertex.BufferUploader;
import com.mojang.blaze3d.vertex.ByteBufferBuilder;
import com.mojang.blaze3d.vertex.MeshData;
//#else
import com.mojang.blaze3d.vertex.Tesselator;
//#endif
//#if mc >= 1.17
import com.mojang.blaze3d.vertex.VertexFormat;
import net.minecraft.client.renderer.GameRenderer;
//#else
import net.minecraft.client.Minecraft;
//#endif
import net.minecraft.client.renderer.texture.TextureAtlas;

public final class FxRenderTypes {
//#if mc >= 1.21
    private static final ByteBufferBuilder BYTES = new ByteBufferBuilder(1 << 16);
//#endif

    private FxRenderTypes() {
    }

    static int mode(String material) {
        if ("particles_blend".equals(material)) return 1;
        if ("particles_add".equals(material)) return 2;
        if ("particles_opaque".equals(material)) return 3;
        return 0;
    }

    static VertexConsumer begin(String material) {
        int mode = mode(material);
//#if mc >= 1.17
        RenderSystem.setShader(GameRenderer::getParticleShader);
        RenderSystem.setShaderTexture(0, TextureAtlas.LOCATION_PARTICLES);
//#else
        Minecraft.getInstance().getTextureManager().bind(TextureAtlas.LOCATION_PARTICLES);
//#endif
        RenderSystem.disableCull();
        if (mode == 1) {
            RenderSystem.enableBlend();
            RenderSystem.defaultBlendFunc();
            RenderSystem.depthMask(false);
        } else if (mode == 2) {
            RenderSystem.enableBlend();
            RenderSystem.blendFunc(GlStateManager.SourceFactor.SRC_ALPHA, GlStateManager.DestFactor.ONE);
            RenderSystem.depthMask(false);
        } else {
            RenderSystem.disableBlend();
            RenderSystem.depthMask(true);
        }
//#if mc < 1.17
        RenderSystem.enableAlphaTest();
        RenderSystem.alphaFunc(516, mode == 1 || mode == 2 ? 0.003921569F : 0.1F);
//#endif
//#if mc >= 1.21
        return new BufferBuilder(BYTES, VertexFormat.Mode.QUADS, DefaultVertexFormat.PARTICLE);
//#elif mc >= 1.17
        BufferBuilder builder = Tesselator.getInstance().getBuilder();
        builder.begin(VertexFormat.Mode.QUADS, DefaultVertexFormat.PARTICLE);
        return builder;
//#else
        BufferBuilder builder = Tesselator.getInstance().getBuilder();
        builder.begin(7, DefaultVertexFormat.PARTICLE);
        return builder;
//#endif
    }

    static void end(VertexConsumer buffer) {
//#if mc >= 1.21
        MeshData mesh = ((BufferBuilder) buffer).build();
        if (mesh != null) BufferUploader.drawWithShader(mesh);
//#else
        Tesselator.getInstance().end();
//#endif
        RenderSystem.enableCull();
        RenderSystem.defaultBlendFunc();
        RenderSystem.disableBlend();
        RenderSystem.depthMask(true);
//#if mc < 1.17
        RenderSystem.defaultAlphaFunc();
//#endif
    }
}
//#endif
