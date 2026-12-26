package vmrm.fx;

import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.texture.TextureAtlasSprite;
import net.minecraft.client.renderer.texture.TextureMap;
import net.minecraft.client.resources.IResource;
import net.minecraft.client.resources.IResourceManager;
import net.minecraft.util.ResourceLocation;
import org.apache.logging.log4j.LogManager;
//#if mc >= 1.12
import net.minecraft.client.renderer.texture.PngSizeInfo;
import java.util.function.Function;
//#else
import net.minecraft.client.resources.data.AnimationMetadataSection;
import java.awt.image.BufferedImage;
import javax.imageio.ImageIO;
//#endif

public final class FxSprites {
    private FxSprites() {
    }

    public static boolean blocks(TextureMap map) {
//#if mc >= 1.12
        return map == Minecraft.getMinecraft().getTextureMapBlocks();
//#else
        return map.getTextureType() == 0;
//#endif
    }

    public static TextureAtlasSprite[] registerAll(TextureMap map, String... textures) {
        TextureAtlasSprite[] out = new TextureAtlasSprite[textures.length];
        for (int i = 0; i < textures.length; i++) out[i] = register(map, textures[i]);
        return out;
    }

    public static TextureAtlasSprite register(TextureMap map, String texture) {
        String name = "vmrm_fx/" + texture.replace(':', '/');
        TextureAtlasSprite old = map.getTextureExtry(name);
        if (old != null) return old;
        Sprite sprite = new Sprite(name, new ResourceLocation(texture));
//#if mc >= 1.12
        map.setTextureEntry(sprite);
//#else
        map.setTextureEntry(name, sprite);
//#endif
        return sprite;
    }

    static final class Sprite extends TextureAtlasSprite {
        private final ResourceLocation file;

        Sprite(String name, ResourceLocation texture) {
            super(name);
            this.file = new ResourceLocation(texture.getResourceDomain(), "textures/" + texture.getResourcePath() + ".png");
        }

        @Override
        public boolean hasCustomLoader(IResourceManager manager, ResourceLocation location) {
            return true;
        }

//#if mc >= 1.12
        @Override
        public boolean load(IResourceManager manager, ResourceLocation location, Function<ResourceLocation, TextureAtlasSprite> getter) {
            try {
                PngSizeInfo size = PngSizeInfo.makeFromResource(manager.getResource(file));
                IResource res = manager.getResource(file);
                if (res.getMetadata("animation") != null) loadSprite(size, true);
                else {
                    framesTextureData.clear();
                    setIconWidth(size.pngWidth);
                    setIconHeight(size.pngHeight);
                }
                loadSpriteFrames(res, Minecraft.getMinecraft().gameSettings.mipmapLevels + 1);
                return false;
            } catch (Exception e) {
                LogManager.getLogger("vmrm-fx").error("Could not load particle texture {}", file, e);
                return true;
            }
        }
//#else
        @Override
        public boolean load(IResourceManager manager, ResourceLocation location) {
            try {
                IResource res = manager.getResource(file);
                BufferedImage[] images = new BufferedImage[1 + Minecraft.getMinecraft().gameSettings.mipmapLevels];
                images[0] = ImageIO.read(res.getInputStream());
                AnimationMetadataSection anim = (AnimationMetadataSection) res.getMetadata("animation");
                int w = images[0].getWidth();
                int h = images[0].getHeight();
                if (anim != null || w == h) loadSprite(images, anim, Minecraft.getMinecraft().gameSettings.anisotropicFiltering > 1);
                else {
                    int[][] frame = new int[images.length][];
                    frame[0] = new int[w * h];
                    images[0].getRGB(0, 0, w, h, frame[0], 0, w);
                    framesTextureData.clear();
                    framesTextureData.add(frame);
                    setIconWidth(w);
                    setIconHeight(h);
                }
                return false;
            } catch (Exception e) {
                LogManager.getLogger("vmrm-fx").error("Could not load particle texture {}", file, e);
                return true;
            }
        }
//#endif
    }
}
