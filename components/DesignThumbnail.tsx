'use client';

import { useEffect, useRef, useState } from 'react';
import type { Connection, DesignGroup, DesignItem } from '@/types';
import { ARCHITECTURE_COMPONENTS } from '@/constants';

function endpointName(endpoint: Connection['from']): string {
  return typeof endpoint === 'string' ? endpoint : endpoint?.name ?? '';
}

export function DesignMinimap({
  items = [],
  connections = [],
  designGroups = [],
  className = 'w-full h-full',
}: {
  items?: DesignItem[];
  connections?: Connection[];
  designGroups?: DesignGroup[];
  className?: string;
}) {
  const positioned = items.filter(
    (item) => typeof item.uidata?.x === 'number' && typeof item.uidata?.y === 'number',
  );
  if (positioned.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const rects = positioned.map((item) => {
    const x = item.uidata.x ?? 0;
    const y = item.uidata.y ?? 0;
    const w = item.uidata.width ?? 90;
    const h = item.uidata.height ?? 80;
    const def = item.uidata.type
      ? ARCHITECTURE_COMPONENTS[item.uidata.type as keyof typeof ARCHITECTURE_COMPONENTS]
      : undefined;
    const color = item.uidata.borderColor || item.uidata.color || def?.color || '#4ECDC4';
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
    return { name: item.name, x, y, w, h, color };
  });

  const groups = (designGroups || [])
    .filter(
      (g) =>
        typeof g.uidata?.x === 'number' &&
        typeof g.uidata?.y === 'number' &&
        typeof g.uidata?.width === 'number' &&
        typeof g.uidata?.height === 'number',
    )
    .map((g) => {
      const x = g.uidata!.x!;
      const y = g.uidata!.y!;
      const w = g.uidata!.width!;
      const h = g.uidata!.height!;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + w);
      maxY = Math.max(maxY, y + h);
      return { id: g.id, x, y, w, h, color: g.uidata?.borderColor || '#64748B' };
    });

  const pad = 60;
  const vbX = minX - pad;
  const vbY = minY - pad;
  const vbW = Math.max(200, maxX - minX + pad * 2);
  const vbH = Math.max(200, maxY - minY + pad * 2);
  const byName = new Map(rects.map((r) => [r.name, r]));
  const strokeUnit = Math.max(4, Math.min(14, Math.max(vbW, vbH) / 140));

  return (
    <svg
      viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
      preserveAspectRatio="xMidYMid meet"
      className={`${className} bg-slate-950`}
      role="img"
      aria-label="Architecture diagram preview"
    >
      {groups.map((g) => (
        <rect
          key={g.id}
          x={g.x}
          y={g.y}
          width={g.w}
          height={g.h}
          rx={16}
          fill={`${g.color}12`}
          stroke={g.color}
          strokeWidth={strokeUnit * 0.7}
          strokeDasharray={`${strokeUnit * 2} ${strokeUnit * 1.5}`}
        />
      ))}
      {connections.map((conn, idx) => {
        const from = byName.get(endpointName(conn.from));
        const to = byName.get(endpointName(conn.to));
        if (!from || !to) return null;
        return (
          <line
            key={idx}
            x1={from.x + from.w / 2}
            y1={from.y + from.h / 2}
            x2={to.x + to.w / 2}
            y2={to.y + to.h / 2}
            stroke={conn.uidata?.borderColor || '#38BDF8'}
            strokeWidth={strokeUnit * 0.65}
            strokeOpacity={0.65}
          />
        );
      })}
      {rects.map((r) => (
        <rect
          key={r.name}
          x={r.x}
          y={r.y}
          width={r.w}
          height={r.h}
          rx={12}
          fill={`${r.color}30`}
          stroke={r.color}
          strokeWidth={strokeUnit * 1.1}
        />
      ))}
    </svg>
  );
}

export function DesignThumbnail({
  src,
  alt,
  className,
  accessToken,
  isPublic,
  items,
  connections,
  designGroups,
}: {
  src?: string | null;
  alt: string;
  className: string;
  accessToken?: string;
  isPublic?: boolean;
  items?: DesignItem[];
  connections?: Connection[];
  designGroups?: DesignGroup[];
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isVisible, setIsVisible] = useState(
    () => typeof IntersectionObserver === 'undefined',
  );
  const [privateUrl, setPrivateUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  const needsAuthFetch =
    typeof src === 'string' && src.startsWith('/api/lab-thumbnails/') && !isPublic;

  useEffect(() => {
    if (!needsAuthFetch || isVisible) return;
    if (typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '250px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [needsAuthFetch, isVisible]);

  useEffect(() => {
    setFailed(false);
    if (!needsAuthFetch || !src || !isVisible) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    fetch(src, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
      signal: controller.signal,
      cache: 'no-store',
    }).then(async (response) => {
      if (!response.ok) throw new Error(`Thumbnail request failed: ${response.status}`);
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setPrivateUrl(objectUrl);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setPrivateUrl(undefined);
    };
  }, [src, accessToken, needsAuthFetch, isVisible]);

  const imageUrl = !failed && src ? (needsAuthFetch ? privateUrl : src) : undefined;
  if (imageUrl) {
    return (
      <img
        src={imageUrl}
        alt={alt}
        loading="lazy"
        className={className}
        onError={() => setFailed(true)}
      />
    );
  }
  if (items && items.length > 0) {
    return (
      <div ref={containerRef} className={className}>
        <DesignMinimap
          items={items}
          connections={connections}
          designGroups={designGroups}
          className="h-full w-full"
        />
      </div>
    );
  }
  return <div ref={containerRef} className={className} />;
}
