(function createBrowserBridge() {
    if (window.electronAPI) return;

    const prefix = 'aethrowire:';
    const routes = {
        login: '/login',
        register: '/register',
        'age-restricted': '/age-restricted',
        main: '/app',
        settings: '/settings',
        call: '/call',
        admin: '/admin'
    };

    const read = (key) => {
        const value = window.localStorage.getItem(`${prefix}${key}`);
        if (value === null) return null;
        try {
            return JSON.parse(value);
        } catch (_error) {
            return value;
        }
    };

    const write = (key, value) => {
        window.localStorage.setItem(`${prefix}${key}`, JSON.stringify(value));
        return true;
    };

    const remove = (key) => {
        window.localStorage.removeItem(`${prefix}${key}`);
        return true;
    };

    const notify = ({ title = 'AethroWire', body = '', silent = false } = {}) => {
        if (!('Notification' in window)) return;
        if (Notification.permission === 'granted') {
            new Notification(title, { body, silent, icon: '/assets/icons/icon-256.png' });
            return;
        }
        if (Notification.permission !== 'denied') {
            Notification.requestPermission().then((permission) => {
                if (permission === 'granted') {
                    new Notification(title, { body, silent, icon: '/assets/icons/icon-256.png' });
                }
            });
        }
    };

    window.electronAPI = {
        store: {
            get: async (key) => read(key),
            set: async (key, value) => write(key, value),
            delete: async (key) => remove(key)
        },
        window: {
            minimize: () => undefined,
            maximize: () => undefined,
            close: () => window.close()
        },
        navigate: (page) => {
            window.location.assign(routes[page] || `/${String(page || '').replace(/^\/+/, '')}`);
        },
        notify,
        logout: () => {
            remove('token');
            remove('refreshToken');
            remove('user');
            window.location.assign('/login');
        },
        openExternal: (url) => {
            if (/^https?:\/\//i.test(String(url || ''))) {
                window.open(url, '_blank', 'noopener,noreferrer');
            }
        },
        on: () => () => undefined,
        removeAllListeners: () => undefined,
        getDesktopSources: async () => [],
        checkMediaPermissions: async () => ({ camera: 'prompt', microphone: 'prompt', screen: 'prompt' }),
        requestMediaAccess: async (mediaType) => {
            if (!navigator.mediaDevices?.getUserMedia) return false;
            const constraints = mediaType === 'camera' ? { video: true } : { audio: true };
            try {
                const stream = await navigator.mediaDevices.getUserMedia(constraints);
                stream.getTracks().forEach((track) => track.stop());
                return true;
            } catch (_error) {
                return false;
            }
        },
        updater: {
            checkForUpdates: async () => ({ success: true, available: false, web: true }),
            downloadUpdate: async () => ({ success: false, downloaded: false, web: true }),
            installUpdate: () => undefined,
            getAppVersion: async () => 'Web',
            onUpdateStatus: () => undefined,
            removeUpdateListener: () => undefined
        }
    };

    window.platform = navigator.userAgentData?.platform || navigator.platform || 'Web';
    document.documentElement.classList.add('web-client');
})();
