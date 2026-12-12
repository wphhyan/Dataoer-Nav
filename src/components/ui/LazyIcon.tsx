import React from 'react';
import { isCorsSafeIconUrl, resolveIconUrl } from '../../utils/iconUrl';
import { useInViewOnce } from '../../hooks/useInViewOnce';
import { DarkIconTreatment, getCachedDarkTreatment, scheduleDarkIconDetection } from '../../utils/darkIconDetect';

interface LazyIconProps {
    /** 图标地址；第三方 favicon 服务地址会被自动改写为同源代理地址 */
    src?: string;
    /** 无图标或加载失败时展示的首字母 */
    fallback: string;
    /** 图标盒尺寸类，需与容器保持一致以免布局跳动 */
    sizeClassName?: string;
    alt?: string;
}

/**
 * 懒加载图标。
 *
 * 卡片列表动辄几十个图标，原先 `<img src>` 会在渲染瞬间全部发起请求；
 * 而图标来自第三方服务（实测 1.3s+/个），于是页面 load 之后还会持续变慢。
 * 这里改成：
 * - 进入视口（含 200px 预热）后才真正加载；
 * - 加载前 / 失败后展示首字母占位，不出现破图与布局跳动。
 */
const LazyIcon: React.FC<LazyIconProps> = ({
    src,
    fallback,
    sizeClassName = 'w-5 h-5',
    alt = ''
}) => {
    const { ref, inView } = useInViewOnce<HTMLSpanElement>();
    const [loaded, setLoaded] = React.useState(false);
    const [failed, setFailed] = React.useState(false);
    const [treatment, setTreatment] = React.useState<DarkIconTreatment>('normal');
    const cancelDetectRef = React.useRef<(() => void) | null>(null);

    const url = React.useMemo(() => resolveIconUrl(src), [src]);
    const enableAnonymousCors = url.startsWith('https://') && isCorsSafeIconUrl(url);
    const [prevUrl, setPrevUrl] = React.useState(url);
    if (url !== prevUrl) {
        setPrevUrl(url);
        setLoaded(false);
        setFailed(false);
        setTreatment('normal');
    }
    React.useEffect(() => {
        return () => {
            cancelDetectRef.current?.();
            cancelDetectRef.current = null;
        };
    }, [url]);
    const showImage = Boolean(url) && inView && !failed;

    return (
        <span
            ref={ref}
            className={`relative inline-flex items-center justify-center shrink-0 ${sizeClassName} ${
                treatment === 'light-plate' ? 'dark:bg-white/90 dark:rounded-md dark:p-0.5' : ''
            }`}
        >
            {!loaded && (
                <span className="absolute inset-0 flex items-center justify-center text-sm font-bold text-slate-400 dark:text-slate-500 uppercase">
                    {fallback}
                </span>
            )}
            {showImage && (
                <img
                    key={url}
                    src={url}
                    alt={alt}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    crossOrigin={enableAnonymousCors ? 'anonymous' : undefined}
                    className={`${sizeClassName} object-contain ${
                        treatment === 'invert' ? 'dark:invert dark:brightness-110' : ''
                    }`}
                    onLoad={(e) => {
                        setLoaded(true);
                        const cached = getCachedDarkTreatment(url);
                        if (cached !== undefined) {
                            if (cached !== 'normal') {
                                setTreatment(cached);
                            }
                            return;
                        }
                        cancelDetectRef.current?.();
                        cancelDetectRef.current = scheduleDarkIconDetection(e.currentTarget, url, (result) => {
                            if (result !== 'normal') {
                                setTreatment(result);
                            }
                        });
                    }}
                    onError={() => setFailed(true)}
                />
            )}
        </span>
    );
};

export default LazyIcon;
