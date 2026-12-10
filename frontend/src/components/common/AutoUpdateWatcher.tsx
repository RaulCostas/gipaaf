import React, { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

const CHECK_INTERVAL_MS = 60 * 1000; // Revisar cada 60 segundos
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
 * publicada en el servidor (/version.json) y recarga la aplicación automáticamente
 * sin mostrar carteles ni interrumpir formularios en curso.
 */
export const AutoUpdateWatcher: React.FC = () => {
    const location = useLocation();
    const pendingVersionRef = useRef<string | null>(null);
    const isCheckingRef = useRef(false);
    const prevPathRef = useRef(location.pathname);

    const triggerReload = (newVersion: string) => {
        try {
            const alreadyTried = sessionStorage.getItem(RELOADED_VERSION_KEY);
            if (alreadyTried === newVersion) {
                // Protección anti-bucle si algún caché intermedio aún sirve el index.html anterior
                return;
            }
            sessionStorage.setItem(RELOADED_VERSION_KEY, newVersion);
        } catch {
            // Ignorar errores de sessionStorage (modo privado restringido)
        }

        window.location.reload();
    };

    const checkForUpdate = async () => {
        if (!import.meta.env.PROD || isCheckingRef.current) return;
        isCheckingRef.current = true;

        try {
            const res = await fetch(`/version.json?t=${Date.now()}`, {
                cache: 'no-store',
                headers: {
                    'Cache-Control': 'no-cache, no-store, must-revalidate',
                    Pragma: 'no-cache',
                },
            });

            if (!res.ok) return;
            const data = await res.json();
            const serverVersion = data?.version ? String(data.version) : null;

            if (serverVersion && serverVersion !== __APP_VERSION__) {
                pendingVersionRef.current = serverVersion;
                if (!isUserEditingOrInModal()) {
                    triggerReload(serverVersion);
                }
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
                triggerReload(pendingVersionRef.current);
                return;
            }
            checkForUpdate();
        }
    }, [location.pathname]);

    useEffect(() => {
        if (!import.meta.env.PROD) return;

        // Comprobación inicial tras 3s para no competir con la carga de la pantalla
        const initialTimer = window.setTimeout(() => {
            checkForUpdate();
        }, 3000);

        // Comprobación periódica cada minuto
        const interval = window.setInterval(() => {
            if (pendingVersionRef.current) {
                if (!isUserEditingOrInModal()) {
                    triggerReload(pendingVersionRef.current);
                }
            } else {
                checkForUpdate();
            }
        }, CHECK_INTERVAL_MS);

        // Comprobar al volver a la pestaña o enfocar la ventana
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                checkForUpdate();
            }
        };
        const handleFocus = () => {
            checkForUpdate();
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('focus', handleFocus);

        return () => {
            window.clearTimeout(initialTimer);
            window.clearInterval(interval);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('focus', handleFocus);
        };
    }, []);

    return null;
};

export default AutoUpdateWatcher;
