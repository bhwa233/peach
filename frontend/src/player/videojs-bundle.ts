/* Video.js 10 核心界面与 HLS 媒体元素合包：避免运行时按相对导入发起 90 次小文件瀑布请求。
 * DASH 引擎体积超过 800 KB 且极少用到，由 `./videojs.ts` 的 `ensureDashVideo` 单独按需加载。 */
import '../../../web/vendor/videojs/10.8.0/video-player.js';
import '../../../web/vendor/videojs/10.8.0/media/hlsjs-video.js';
import '../../../web/vendor/videojs/10.8.0/ui/container.js';
import '../../../web/vendor/videojs/10.8.0/ui/play-button.js';
import '../../../web/vendor/videojs/10.8.0/ui/mute-button.js';
import '../../../web/vendor/videojs/10.8.0/ui/fullscreen-button.js';
import '../../../web/vendor/videojs/10.8.0/ui/pip-button.js';
import '../../../web/vendor/videojs/10.8.0/ui/time-slider.js';
import '../../../web/vendor/videojs/10.8.0/ui/volume-slider.js';
import '../../../web/vendor/videojs/10.8.0/ui/slider-track.js';
import '../../../web/vendor/videojs/10.8.0/ui/slider-fill.js';
import '../../../web/vendor/videojs/10.8.0/ui/slider-buffer.js';
import '../../../web/vendor/videojs/10.8.0/ui/slider-thumb.js';
import '../../../web/vendor/videojs/10.8.0/ui/slider-value.js';
import '../../../web/vendor/videojs/10.8.0/locales/zh-CN.js';

export const videojsReady = true;
