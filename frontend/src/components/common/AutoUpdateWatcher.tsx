import React, { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

const CHECK_INTERVAL_MS = 60 * 1000; // Revisar cada 60 segundos
const PENDING_POLL_MS = 3 * 1000; // Si hay actualización pendiente (modal abierto), revisar cada 3s si ya cerró
const FOCUS_THROTTLE_MS = 5 * 1000; // Evitar múltiples consultas seguidas al cambiar rápido de pestaña
const RELOADED_VERSION_KEY = 'gipaaf_reloaded_version';

/**
 * Determina si el usuario está en medio de una edición activa (modal abierto o escribiendo en un formulario)
 * para no interrumpirlo ni hacerle perder datos al recargar automáticamente.
 */
const isUserEditingOrInModal = (): boolean => {
    // 1. Verificar si hay algún modal/diálogo abierto en pantalla
    const openModal = document.querySelector(
        '[role="dialog"], [aria-modal="true"], .fixed.inset-0.z-50'
    );
    if (openModal) return true;

    // 2. Verificar si el usuario tiene foco en un campo de entrada dentro de un formulario
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl) {
        const tag = activeEl.tagName;
        if ((tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') && activeEl.closest('form')) {
            return true;
        }
    }

    return false;
};

/**
 * Componente invisible que verifica silenciosamente si existe una nueva compilación
 * publicada en el servidor (/version.json) y fuerza una recarga real sin caché
 * (equivalente a Ctrl+F5) sin mostrar carteles ni interrumpir formularios en curso.
 */
export const AutoUpdateWatcher: React.FC = () => {
    const location = useLocation();
    const pendingVersionRef = useRef<string | null>(null);
    const isCheckingRef = useRef(false);
    const isReloadingRef = useRef(false);
    const lastCheckTsRef = useRef(0);
    const prevPathRef = useRef(location.pathname);

    const triggerHardReload = async (newVersion: string) => {
        if (isReloadingRef.current) return;

        try {
            const alreadyTried = sessionStorage.getItem(RELOADED_VERSION_KEY);
            if (alreadyTried === newVersion) {
                // Protección anti-bucle si algún caché externo insistiera en servir una versión antigua
                return;
            }
        } catch {
            // Ignorar errores de sessionStorage (modo privado restringido)
        }

        isReloadingRef.current = true;

        try {
            // 1. Verificar que el nuevo index.html ya responde bien en el servidor
            //    (evita recargar a mitad de un deploy o durante una caída momentánea)
            const probeRes = await fetch(`/?_v=${encodeURIComponent(newVersion)}`, {
                cache: 'no-store',
                headers: {
                    'Cache-Control': 'no-cache, no-store, must-revalidate',
                    Pragma: 'no-cache',
                },
            });
            const contentType = probeRes.headers.get('content-type') || '';
            if (!probeRes.ok || !contentType.includes('text/html')) {
                isReloadingRef.current = false;
                return;
            }

            // 2. Limpiar Cache Storage del navegador si existiera
            if ('caches' in window) {
                const cacheKeys = await caches.keys();
                await Promise.all(cacheKeys.map((key) => caches.delete(key)));
            }

            // 3. Registrar intento y navegar con query param ?_v=<version> para saltar
            //    por completo el caché HTTP del navegador y proxies (equivalente a Ctrl+F5)
            try {
                sessionStorage.setItem(RELOADED_VERSION_KEY, newVersion);
            } catch {
                // Ignorar
            }

            const url = new URL(window.location.href);
            url.searchParams.set('_v', newVersion);
            window.location.replace(url.toString());
        } catch {
            isReloadingRef.current = false;
        }
    };

    const checkForUpdate = async (force = false) => {
        if (!import.meta.env.PROD || isCheckingRef.current || isReloadingRef.current) return;

        const now = Date.now();
        if (!force && now - lastCheckTsRef.current < FOCUS_THROTTLE_MS) return;

        isCheckingRef.current = true;
        lastCheckTsRef.current = now;

        try {
            const res = await fetch(`/version.json?t=${now}`, {
                cache: 'no-store',
                headers: {
                    'Cache-Control': 'no-cache, no-store, must-revalidate',
                    Pragma: 'no-cache',
                },
            });

            if (!res.ok) return;
            const contentType = res.headers.get('content-type') || '';
            if (!contentType.includes('application/json')) return;

            const data = await res.json();
            const serverVersion = data?.version ? String(data.version) : null;

            if (!serverVersion) return;

            if (serverVersion === __APP_VERSION__) {
                // Estamos al día: limpiar cualquier marca de recarga previa
                pendingVersionRef.current = null;
                try {
                    sessionStorage.removeItem(RELOADED_VERSION_KEY);
                } catch {
                    // Ignorar
                }
                return;
            }

            pendingVersionRef.current = serverVersion;
            if (!isUserEditingOrInModal()) {
                await triggerHardReload(serverVersion);
            }
        } catch {
            // Silencioso si no hay red o falla temporalmente
        } finally {
            isCheckingRef.current = false;
        }
    };

    // Si había una actualización pendiente mientras el usuario llenaba un formulario/modal,
    // recargar automáticamente apenas cambie de pantalla
    useEffect(() => {
        if (prevPathRef.current !== location.pathname) {
            prevPathRef.current = location.pathname;
            if (pendingVersionRef.current) {
                triggerHardReload(pendingVersionRef.current);
                return;
            }
            checkForUpdate(true);
        }
    }, [location.pathname]);

    useEffect(() => {
        if (!import.meta.env.PROD) return;

        // Comprobación inicial tras 2s para no competir con el render inicial
        const initialTimer = window.setTimeout(() => {
            checkForUpdate(true);
        }, 2000);

        // Comprobación periódica cada minuto contra el servidor
        const checkInterval = window.setInterval(() => {
            if (pendingVersionRef.current) {
                if (!isUserEditingOrInModal()) {
                    triggerHardReload(pendingVersionRef.current);
                }
            } else {
                checkForUpdate(true);
            }
        }, CHECK_INTERVAL_MS);

        // Si ya detectamos una nueva versión pero había un modal abierto, revisar cada 3s
        // localmente (sin tráfico de red) para recargar apenas se cierre el modal
        const pendingInterval = window.setInterval(() => {
            if (pendingVersionRef.current && !isUserEditingOrInModal()) {
                triggerHardReload(pendingVersionRef.current);
            }
        }, PENDING_POLL_MS);

        // Comprobar al volver a la pestaña o enfocar la ventana
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                checkForUpdate(false);
            }
        };
        const handleFocus = () => {
            checkForUpdate(false);
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('focus', handleFocus);

        return () => {
            window.clearTimeout(initialTimer);
            window.clearInterval(checkInterval);
            window.clearInterval(pendingInterval);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('focus', handleFocus);
        };
    }, []);

    return null;
};

export default AutoUpdateWatcher;
