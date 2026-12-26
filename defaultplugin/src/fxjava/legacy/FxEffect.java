package vmrm.fx;

import com.google.gson.JsonElement;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.ActiveRenderInfo;
import net.minecraft.client.renderer.Tessellator;
import net.minecraft.client.renderer.texture.TextureAtlasSprite;
import net.minecraft.client.renderer.texture.TextureMap;
import net.minecraft.entity.Entity;
import net.minecraft.world.World;
import org.lwjgl.opengl.GL11;

import java.util.List;
//#if mc >= 1.12
import net.minecraft.block.Block;
import net.minecraft.client.particle.Particle;
import net.minecraft.client.renderer.BufferBuilder;
import net.minecraft.client.renderer.GlStateManager;
import net.minecraft.client.renderer.vertex.DefaultVertexFormats;
import net.minecraft.util.math.AxisAlignedBB;
import net.minecraft.util.math.BlockPos;
import net.minecraft.util.math.Vec3d;
//#else
import net.minecraft.block.Block;
import net.minecraft.client.particle.EntityFX;
import net.minecraft.util.AxisAlignedBB;
import net.minecraft.util.MathHelper;
//#endif

//#if mc >= 1.12
public class FxEffect extends Particle implements FxCore.Host {
//#else
public class FxEffect extends EntityFX implements FxCore.Host {
//#endif
    final FxCore core;

    FxEffect(World level, FxDef def, double x, double y, double z, FxCore parent, boolean single, double yaw) {
        super(level, x, y, z);
//#if mc >= 1.12
        this.canCollide = false;
//#else
        this.noClip = true;
//#endif
        this.particleGravity = 0;
        this.particleMaxAge = Integer.MAX_VALUE;
        this.core = new FxCore(this, def, x, y, z, parent, single, yaw);
    }

    @Override
    public int getFXLayer() {
        return 3;
    }

//#if mc >= 1.12
    @Override
    public void setExpired() {
        core.remove();
        super.setExpired();
    }

    @Override
    public void onUpdate() {
        prevPosX = posX;
        prevPosY = posY;
        prevPosZ = posZ;
        core.tick();
        setPosition(core.x, core.y, core.z);
        if (!core.alive()) setExpired();
    }
//#else
    @Override
    public void setDead() {
        core.remove();
        super.setDead();
    }

    @Override
    public void onUpdate() {
        prevPosX = posX;
        prevPosY = posY;
        prevPosZ = posZ;
        core.tick();
        setPosition(core.x, core.y, core.z);
        if (!core.alive()) setDead();
    }
//#endif

    static int mode(String material) {
        if ("particles_blend".equals(material)) return 1;
        if ("particles_add".equals(material)) return 2;
        if ("particles_opaque".equals(material)) return 3;
        return 0;
    }

//#if mc >= 1.12
    @Override
    public void renderParticle(BufferBuilder buffer, Entity view, float pt, float rotationX, float rotationZ, float rotationYZ, float rotationXY, float rotationXZ) {
        Vec3d eye = ActiveRenderInfo.getCameraPosition();
        double[] right = {-rotationX, 0, -rotationYZ};
        double[] up = {rotationXY, rotationZ, rotationXZ};
        double ex = eye.x, ey = eye.y, ez = eye.z;
//#else
    @Override
    public void renderParticle(Tessellator tess, float pt, float rotationX, float rotationXZ, float rotationZ, float rotationYZ, float rotationXY) {
        Entity view = Minecraft.getMinecraft().renderViewEntity;
        double[] right = {-ActiveRenderInfo.rotationX, 0, -ActiveRenderInfo.rotationZ};
        double[] up = {ActiveRenderInfo.rotationYZ, ActiveRenderInfo.rotationXZ, ActiveRenderInfo.rotationXY};
        double ex = ActiveRenderInfo.objectX, ey = ActiveRenderInfo.objectY, ez = ActiveRenderInfo.objectZ;
//#endif
        if (view == null) return;
        double ox = view.lastTickPosX + (view.posX - view.lastTickPosX) * pt;
        double oy = view.lastTickPosY + (view.posY - view.lastTickPosY) * pt;
        double oz = view.lastTickPosZ + (view.posZ - view.lastTickPosZ) * pt;
        TextureAtlasSprite sprite = FxRuntime.sprite(core.def.id);
        float u0 = sprite != null ? sprite.getMinU() : 0, u1 = sprite != null ? sprite.getMaxU() : 1;
        float v0 = sprite != null ? sprite.getMinV() : 0, v1 = sprite != null ? sprite.getMaxV() : 1;
        int mode = mode(core.def.material);
        float cutoff = mode == 1 || mode == 2 ? 0.003921569F : 0.1F;
//#if mc >= 1.12
        Minecraft.getMinecraft().getTextureManager().bindTexture(TextureMap.LOCATION_BLOCKS_TEXTURE);
        int minFilter = GL11.glGetTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_MIN_FILTER);
        GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_MIN_FILTER, GL11.GL_NEAREST);
        GlStateManager.pushMatrix();
        GlStateManager.translate(ex, ey, ez);
        GlStateManager.disableLighting();
        GlStateManager.disableCull();
        GlStateManager.enableAlpha();
        GlStateManager.alphaFunc(GL11.GL_GREATER, cutoff);
        if (mode == 1 || mode == 2) {
            GlStateManager.enableBlend();
            GlStateManager.blendFunc(GlStateManager.SourceFactor.SRC_ALPHA, mode == 2 ? GlStateManager.DestFactor.ONE : GlStateManager.DestFactor.ONE_MINUS_SRC_ALPHA);
            GlStateManager.depthMask(false);
        } else {
            GlStateManager.disableBlend();
            GlStateManager.depthMask(true);
        }
        GlStateManager.color(1, 1, 1, 1);
        Tessellator tess = Tessellator.getInstance();
        BufferBuilder out = tess.getBuffer();
        out.begin(GL11.GL_QUADS, DefaultVertexFormats.PARTICLE_POSITION_TEX_COLOR_LMAP);
        core.render((x, y, z, u, v, r, g, b, a, light) -> out.pos(x, y, z).tex(u, v).color(r, g, b, a).lightmap(light >> 16 & 65535, light & 65535).endVertex(),
                ox + ex, oy + ey, oz + ez, right, up, u0, u1, v0, v1, pt);
        tess.draw();
        GlStateManager.enableCull();
        GlStateManager.depthMask(true);
        GlStateManager.blendFunc(GlStateManager.SourceFactor.SRC_ALPHA, GlStateManager.DestFactor.ONE_MINUS_SRC_ALPHA);
        GlStateManager.disableBlend();
        GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_MIN_FILTER, minFilter);
        GlStateManager.alphaFunc(GL11.GL_GREATER, 0.1F);
        GlStateManager.popMatrix();
//#else
        Minecraft.getMinecraft().getTextureManager().bindTexture(TextureMap.locationBlocksTexture);
        int minFilter = GL11.glGetTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_MIN_FILTER);
        GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_MIN_FILTER, GL11.GL_NEAREST);
        GL11.glPushMatrix();
        GL11.glTranslated(ex, ey, ez);
        GL11.glDisable(GL11.GL_LIGHTING);
        GL11.glDisable(GL11.GL_CULL_FACE);
        GL11.glEnable(GL11.GL_ALPHA_TEST);
        GL11.glAlphaFunc(GL11.GL_GREATER, cutoff);
        if (mode == 1 || mode == 2) {
            GL11.glEnable(GL11.GL_BLEND);
            GL11.glBlendFunc(GL11.GL_SRC_ALPHA, mode == 2 ? GL11.GL_ONE : GL11.GL_ONE_MINUS_SRC_ALPHA);
            GL11.glDepthMask(false);
        } else {
            GL11.glDisable(GL11.GL_BLEND);
            GL11.glDepthMask(true);
        }
        GL11.glColor4f(1, 1, 1, 1);
        tess.startDrawingQuads();
        core.render((x, y, z, u, v, r, g, b, a, light) -> {
                    tess.setBrightness(light);
                    tess.setColorRGBA_F(r, g, b, a);
                    tess.addVertexWithUV(x, y, z, u, v);
                },
                ox + ex, oy + ey, oz + ez, right, up, u0, u1, v0, v1, pt);
        tess.draw();
        GL11.glEnable(GL11.GL_CULL_FACE);
        GL11.glDepthMask(true);
        GL11.glBlendFunc(GL11.GL_SRC_ALPHA, GL11.GL_ONE_MINUS_SRC_ALPHA);
        GL11.glDisable(GL11.GL_BLEND);
        GL11.glTexParameteri(GL11.GL_TEXTURE_2D, GL11.GL_TEXTURE_MIN_FILTER, minFilter);
        GL11.glAlphaFunc(GL11.GL_GREATER, 0.1F);
        GL11.glPopMatrix();
//#endif
    }

    @Override
    public double[] collide(double x0, double y0, double z0, double x1, double y1, double z1, double dx, double dy, double dz) {
//#if mc >= 1.12
        AxisAlignedBB box = new AxisAlignedBB(x0, y0, z0, x1, y1, z1);
        List<AxisAlignedBB> list = world.getCollisionBoxes(null, box.expand(dx, dy, dz));
        for (AxisAlignedBB bb : list) dy = bb.calculateYOffset(box, dy);
        box = box.offset(0, dy, 0);
        for (AxisAlignedBB bb : list) dx = bb.calculateXOffset(box, dx);
        box = box.offset(dx, 0, 0);
        for (AxisAlignedBB bb : list) dz = bb.calculateZOffset(box, dz);
//#else
        AxisAlignedBB box = AxisAlignedBB.getBoundingBox(x0, y0, z0, x1, y1, z1);
        List<?> list = worldObj.getCollidingBoundingBoxes(this, box.addCoord(dx, dy, dz));
        for (Object o : list) dy = ((AxisAlignedBB) o).calculateYOffset(box, dy);
        box.offset(0, dy, 0);
        for (Object o : list) dx = ((AxisAlignedBB) o).calculateXOffset(box, dx);
        box.offset(dx, 0, 0);
        for (Object o : list) dz = ((AxisAlignedBB) o).calculateZOffset(box, dz);
//#endif
        return new double[]{dx, dy, dz};
    }

    @Override
    public String block(double x, double y, double z) {
//#if mc >= 1.12
        Object key = Block.REGISTRY.getNameForObject(world.getBlockState(new BlockPos(x, y, z)).getBlock());
//#else
        Object key = Block.blockRegistry.getNameForObject(worldObj.getBlock(MathHelper.floor_double(x), MathHelper.floor_double(y), MathHelper.floor_double(z)));
//#endif
        return key != null ? key.toString() : "minecraft:air";
    }

    @Override
    public int light(double x, double y, double z) {
//#if mc >= 1.12
        BlockPos bp = new BlockPos(x, y, z);
        return world.isBlockLoaded(bp) ? world.getCombinedLight(bp, 0) : 0;
//#else
        int bx = MathHelper.floor_double(x), by = MathHelper.floor_double(y), bz = MathHelper.floor_double(z);
        return worldObj.blockExists(bx, by, bz) ? worldObj.getLightBrightnessForSkyBlocks(bx, by, bz, 0) : 0;
//#endif
    }

    @Override
    public void sound(FxDef def, String name, double[] pos) {
//#if mc >= 1.12
        FxRuntime.sound(world, def, name, pos);
//#else
        FxRuntime.sound(worldObj, def, name, pos);
//#endif
    }

    @Override
    public FxDef def(String id, String from) {
        return FxRuntime.def(id, from);
    }

    @Override
    public FxCore child(FxDef def, double[] pos, FxCore parent, JsonElement pre, boolean single, double yaw) {
//#if mc >= 1.12
        FxEffect e = FxRuntime.spawnChild(world, def, pos, parent, pre, single, yaw);
//#else
        FxEffect e = FxRuntime.spawnChild(worldObj, def, pos, parent, pre, single, yaw);
//#endif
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
                return !entity.isDead;
            }

            @Override
            public double x() {
                return entity.posX;
            }

            @Override
            public double y() {
                return entity.posY;
            }

            @Override
            public double z() {
                return entity.posZ;
            }

            @Override
            public double yaw() {
                return entity.rotationYaw;
            }

            @Override
            public double[] box() {
//#if mc >= 1.12
                AxisAlignedBB b = entity.getEntityBoundingBox();
//#else
                AxisAlignedBB b = entity.boundingBox;
//#endif
                return new double[]{b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ};
            }
        };
    }
}
