// Auth.js - Login & Register Logic

const API_URL = window.location.protocol === 'file:'
    ? 'https://api.aethrowire.com/api'
    : `${window.location.origin}/api`;

// DOM Elements
const loginForm = document.getElementById('login-form');
const registerForm = document.getElementById('register-form');
const errorMessage = document.getElementById('error-message');
const togglePasswordBtn = document.getElementById('toggle-password');
const twofaModal = document.getElementById('twofa-modal');
const twofaForm = document.getElementById('twofa-form');
const twofaErrorMessage = document.getElementById('twofa-error-message');
const closeTwofaModalBtn = document.getElementById('close-twofa-modal');
const deviceApprovalModal = document.getElementById('device-approval-modal');
const deviceApprovalForm = document.getElementById('device-approval-form');
const deviceApprovalError = document.getElementById('device-approval-error');
const deviceApprovalStatus = document.getElementById('device-approval-status');
const closeDeviceApprovalBtn = document.getElementById('close-device-approval');

let pendingTwoFactorToken = null;
let pendingRemember = false;
let pendingApprovalToken = null;
let approvalPollTimer = null;

async function getDeviceInfo() {
    const platform = window.platform || navigator.platform || 'Unknown';
    let deviceId = await window.electronAPI.store.get('deviceId');
    if (!deviceId) {
        if (window.crypto?.randomUUID) {
            deviceId = window.crypto.randomUUID();
        } else {
            deviceId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
        }
        await window.electronAPI.store.set('deviceId', deviceId);
    }
    return {
        deviceId,
        deviceName: platform,
        appName: 'AethroWire'
    };
}

// Title bar controls
document.getElementById('minimize-btn')?.addEventListener('click', () => {
    window.electronAPI.window.minimize();
});

document.getElementById('maximize-btn')?.addEventListener('click', () => {
    window.electronAPI.window.maximize();
});

document.getElementById('close-btn')?.addEventListener('click', () => {
    window.electronAPI.window.close();
});

// Navigation between login and register
document.getElementById('goto-register')?.addEventListener('click', (e) => {
    e.preventDefault();
    window.electronAPI.navigate('register');
});

document.getElementById('goto-login')?.addEventListener('click', (e) => {
    e.preventDefault();
    window.electronAPI.navigate('login');
});

const hcaptchaWidgets = {};
const captchaStates = {};
let hcaptchaScriptPromise = null;

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function clearHcaptchaWidget(prefix) {
    const widgetId = hcaptchaWidgets[prefix];
    if (widgetId !== undefined && window.hcaptcha?.remove) {
        try {
            window.hcaptcha.remove(widgetId);
        } catch (error) {
            console.warn('hCaptcha remove failed:', error);
        }
    }
    delete hcaptchaWidgets[prefix];
}

function waitForHcaptcha(startedAt, resolve, reject) {
    if (window.hcaptcha?.render) {
        resolve(window.hcaptcha);
        return;
    }
    if (Date.now() - startedAt > 8000) {
        reject(new Error('hCaptcha load timeout'));
        return;
    }
    setTimeout(() => waitForHcaptcha(startedAt, resolve, reject), 150);
}

function loadHcaptchaScript() {
    if (window.hcaptcha?.render) {
        return Promise.resolve(window.hcaptcha);
    }
    if (hcaptchaScriptPromise) {
        return hcaptchaScriptPromise;
    }

    hcaptchaScriptPromise = new Promise((resolve, reject) => {
        const existingScript = document.querySelector('script[data-hcaptcha-api]');
        const startedAt = Date.now();
        const handleReady = () => waitForHcaptcha(startedAt, resolve, reject);

        if (existingScript) {
            handleReady();
            return;
        }

        const script = document.createElement('script');
        script.src = 'https://js.hcaptcha.com/1/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.dataset.hcaptchaApi = 'true';
        script.onload = handleReady;
        script.onerror = () => reject(new Error('hCaptcha script failed'));
        document.head.appendChild(script);
    }).catch((error) => {
        hcaptchaScriptPromise = null;
        throw error;
    });

    return hcaptchaScriptPromise;
}

function renderCaptchaUnavailable(prefix, message) {
    const group = document.getElementById(`${prefix}-captcha-group`);
    const container = document.getElementById(`${prefix}-captcha-widget`);
    if (!group || !container) return;

    clearHcaptchaWidget(prefix);
    captchaStates[prefix] = { provider: 'unavailable' };
    group.classList.remove('hidden');
    container.innerHTML = `
        <div class="captcha-unavailable">
            ${escapeHtml(message || 'Guvenlik dogrulamasi yuklenemedi.')}
        </div>
    `;
}

async function renderHcaptcha(prefix, siteKey) {
    const container = document.getElementById(`${prefix}-captcha-widget`);
    if (!container || !siteKey) return;

    try {
        const hcaptcha = await loadHcaptchaScript();
        if (hcaptchaWidgets[prefix] !== undefined) {
            hcaptcha.reset(hcaptchaWidgets[prefix]);
            captchaStates[prefix] = { provider: 'hcaptcha', token: '' };
            return;
        }

        container.innerHTML = '';
        hcaptchaWidgets[prefix] = hcaptcha.render(container, {
            sitekey: siteKey,
            callback: (token) => {
                captchaStates[prefix] = { provider: 'hcaptcha', token: String(token || '') };
            },
            'error-callback': () => {
                renderCaptchaUnavailable(prefix, 'hCaptcha dogrulamasi baslatilamadi. Sitekey/domain ayarini kontrol edin.');
            },
            'expired-callback': () => {
                captchaStates[prefix] = { provider: 'hcaptcha', token: '' };
                resetCaptcha(prefix);
            }
        });
        captchaStates[prefix] = { provider: 'hcaptcha', token: '' };
    } catch (error) {
        console.warn('hCaptcha load failed:', error);
        renderCaptchaUnavailable(prefix, 'hCaptcha yuklenemedi. Sitekey/domain ayarini kontrol edin.');
    }
}

function renderLocalCaptcha(prefix, captcha) {
    const container = document.getElementById(`${prefix}-captcha-widget`);
    if (!container || !captcha?.challengeToken || !captcha?.question) return;

    clearHcaptchaWidget(prefix);
    captchaStates[prefix] = {
        provider: 'local',
        token: captcha.challengeToken
    };

    container.innerHTML = `
        <div class="captcha-row captcha-local">
            <span class="captcha-question">${escapeHtml(captcha.question)}</span>
            <input
                type="text"
                class="captcha-answer-input"
                id="${prefix}-captcha-answer"
                inputmode="numeric"
                autocomplete="off"
                placeholder="Cevap"
                aria-label="Dogrulama cevabi"
            >
            <button type="button" class="captcha-refresh" data-captcha-refresh="${prefix}">Yenile</button>
        </div>
    `;

    container
        .querySelector(`[data-captcha-refresh="${prefix}"]`)
        ?.addEventListener('click', () => loadCaptcha(prefix));
}

// Toggle password visibility
if (togglePasswordBtn) {
    togglePasswordBtn.addEventListener('click', () => {
        const passwordInput = document.getElementById('password');
        const eyeOpen = togglePasswordBtn.querySelector('.eye-open');
        const eyeClosed = togglePasswordBtn.querySelector('.eye-closed');

        if (passwordInput.type === 'password') {
            passwordInput.type = 'text';
            eyeOpen.classList.add('hidden');
            eyeClosed.classList.remove('hidden');
        } else {
            passwordInput.type = 'password';
            eyeOpen.classList.remove('hidden');
            eyeClosed.classList.add('hidden');
        }
    });
}

// Password strength indicator
const passwordInput = document.getElementById('password');
const passwordStrength = document.getElementById('password-strength');

if (passwordInput && passwordStrength) {
    passwordInput.addEventListener('input', () => {
        const password = passwordInput.value;
        const strength = calculatePasswordStrength(password);
        passwordStrength.setAttribute('data-strength', strength.level);
        passwordStrength.querySelector('.strength-text').textContent = strength.text;
    });
}

function calculatePasswordStrength(password) {
    let score = 0;

    if (password.length >= 8) score++;
    if (password.length >= 12) score++;
    if (/[A-Z]/.test(password)) score++;
    if (/[0-9]/.test(password)) score++;
    if (/[^A-Za-z0-9]/.test(password)) score++;

    if (score <= 1) return { level: 1, text: 'Zayıf' };
    if (score === 2) return { level: 2, text: 'Orta' };
    if (score === 3) return { level: 3, text: 'İyi' };
    return { level: 4, text: 'Güçlü' };
}

function validatePasswordStrength(password) {
    const value = String(password || '');
    if (value.length < 8) {
        return { valid: false, message: 'Şifre en az 8 karakter olmalı' };
    }

    const hasLower = /[a-z]/.test(value);
    const hasUpper = /[A-Z]/.test(value);
    const hasDigit = /[0-9]/.test(value);
    const hasSymbol = /[^A-Za-z0-9]/.test(value);
    const categories = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;

    if (categories < 3) {
        return {
            valid: false,
            message: 'Şifre en az üç farklı karakter türü içermeli (büyük, küçük, rakam, sembol)'
        };
    }

    return { valid: true };
}

// Passkey helpers
function supportsPasskeys() {
    return !!window.PublicKeyCredential && typeof navigator.credentials?.get === 'function';
}

function bufferToBase64url(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    bytes.forEach((b) => {
        binary += String.fromCharCode(b);
    });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64urlToBuffer(base64url) {
    const base64 = String(base64url || '').replace(/-/g, '+').replace(/_/g, '/');
    const padding = base64.length % 4 ? '='.repeat(4 - (base64.length % 4)) : '';
    const binary = atob(base64 + padding);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
}

function decodeRequestOptions(options) {
    return {
        ...options,
        challenge: base64urlToBuffer(options.challenge),
        allowCredentials: (options.allowCredentials || []).map((cred) => ({
            ...cred,
            id: base64urlToBuffer(cred.id)
        }))
    };
}

function encodeAssertionForServer(credential) {
    return {
        id: credential.id,
        rawId: bufferToBase64url(credential.rawId),
        type: credential.type,
        response: {
            authenticatorData: bufferToBase64url(credential.response.authenticatorData),
            clientDataJSON: bufferToBase64url(credential.response.clientDataJSON),
            signature: bufferToBase64url(credential.response.signature),
            userHandle: credential.response.userHandle
                ? bufferToBase64url(credential.response.userHandle)
                : null
        },
        clientExtensionResults: credential.getClientExtensionResults?.() || {}
    };
}

// Captcha helpers
async function loadCaptcha(prefix) {
    const group = document.getElementById(`${prefix}-captcha-group`);
    if (!group) return;

    try {
        const response = await fetch(`${API_URL}/auth/captcha`);
        const data = await response.json();
        if (!data.success || !data.data?.enabled) {
            group.classList.add('hidden');
            captchaStates[prefix] = { provider: 'disabled' };
            clearHcaptchaWidget(prefix);
            return;
        }

        group.classList.remove('hidden');
        if (data.data.provider === 'local') {
            const isLocalDevelopment = data.data.developmentOnly === true
                && ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
            if (isLocalDevelopment) {
                renderLocalCaptcha(prefix, data.data);
                return;
            }
            renderCaptchaUnavailable(prefix, 'Sunucu eski yerel doğrulamayı gönderdi. hCaptcha yapılandırmasını kontrol edin.');
            return;
        }

        if (data.data.provider === 'hcaptcha') {
            await renderHcaptcha(prefix, data.data.siteKey);
            return;
        }

        if (data.data.provider === 'unavailable') {
            renderCaptchaUnavailable(prefix, 'hCaptcha sunucuda yapılandırılamadı. Lütfen daha sonra tekrar deneyin.');
            return;
        }

        renderCaptchaUnavailable(prefix, 'Doğrulama sağlayıcısı desteklenmiyor.');
    } catch (error) {
        group.classList.add('hidden');
        captchaStates[prefix] = { provider: 'unavailable' };
    }
}

function getCaptchaPayload(prefix) {
    const state = captchaStates[prefix];
    if (state?.provider === 'local') {
        const answer = document.getElementById(`${prefix}-captcha-answer`)?.value?.trim() || '';
        return {
            captchaToken: state.token,
            captchaAnswer: answer
        };
    }

    const widgetId = hcaptchaWidgets[prefix];
    if (widgetId === undefined || !window.hcaptcha) return {};
    return {
        captchaToken: captchaStates[prefix]?.token || window.hcaptcha.getResponse(widgetId)
    };
}

function resetCaptcha(prefix) {
    if (captchaStates[prefix]?.provider === 'local') {
        const answer = document.getElementById(`${prefix}-captcha-answer`);
        if (answer) answer.value = '';
        return;
    }

    if (window.hcaptcha && hcaptchaWidgets[prefix] !== undefined) {
        window.hcaptcha.reset(hcaptchaWidgets[prefix]);
        captchaStates[prefix] = { provider: 'hcaptcha', token: '' };
    }
}

// Show error message
function showError(message) {
    if (errorMessage) {
        errorMessage.textContent = message;
        errorMessage.classList.remove('hidden');
    }
}

// Hide error message
function hideError() {
    if (errorMessage) {
        errorMessage.classList.add('hidden');
    }
}

function showTwofaError(message) {
    if (twofaErrorMessage) {
        twofaErrorMessage.textContent = message;
        twofaErrorMessage.classList.remove('hidden');
    }
}

function hideTwofaError() {
    if (twofaErrorMessage) {
        twofaErrorMessage.classList.add('hidden');
    }
}

function openTwoFactorModal(token) {
    pendingTwoFactorToken = token;
    if (twofaForm) twofaForm.reset();
    hideTwofaError();
    if (twofaModal) {
        twofaModal.classList.remove('hidden');
        const input = document.getElementById('twofa-code-input');
        input?.focus();
    }
}

function closeTwoFactorModal() {
    pendingTwoFactorToken = null;
    if (twofaForm) twofaForm.reset();
    hideTwofaError();
    if (twofaModal) {
        twofaModal.classList.add('hidden');
    }
}

function showDeviceApprovalError(message) {
    if (deviceApprovalError) {
        deviceApprovalError.textContent = message;
        deviceApprovalError.classList.remove('hidden');
    }
}

function hideDeviceApprovalError() {
    if (deviceApprovalError) {
        deviceApprovalError.classList.add('hidden');
    }
}

function openDeviceApprovalModal(token) {
    pendingApprovalToken = token;
    if (deviceApprovalForm) deviceApprovalForm.reset();
    hideDeviceApprovalError();
    if (deviceApprovalStatus) {
        deviceApprovalStatus.textContent = 'Bu cihaz için onay bekleniyor.';
    }
    if (deviceApprovalModal) {
        deviceApprovalModal.classList.remove('hidden');
    }
    startApprovalPolling();
}

function closeDeviceApprovalModal() {
    pendingApprovalToken = null;
    pendingRemember = false;
    stopApprovalPolling();
    if (deviceApprovalForm) deviceApprovalForm.reset();
    hideDeviceApprovalError();
    if (deviceApprovalModal) {
        deviceApprovalModal.classList.add('hidden');
    }
}

function startApprovalPolling() {
    stopApprovalPolling();
    approvalPollTimer = setInterval(() => {
        checkDeviceApproval(false);
    }, 5000);
}

function stopApprovalPolling() {
    if (approvalPollTimer) {
        clearInterval(approvalPollTimer);
        approvalPollTimer = null;
    }
}

async function checkDeviceApproval(showLoading = true) {
    if (!pendingApprovalToken) {
        showDeviceApprovalError('Onay isteği bulunamadı');
        return;
    }

    const btn = document.getElementById('device-approval-check');
    if (showLoading) setLoading(btn, true);

    try {
        const response = await fetch(`${API_URL}/auth/device-approval`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ approvalToken: pendingApprovalToken })
        });

        const data = await response.json();
        if (!data.success) {
            showDeviceApprovalError(data.message || 'Onay kontrolü başarısız');
            if (deviceApprovalStatus) {
                deviceApprovalStatus.textContent = 'Onay bekleniyor.';
            }
            stopApprovalPolling();
            return;
        }

        if (data.data?.pending) {
            const expiresAt = data.data.expiresAt ? new Date(data.data.expiresAt) : null;
            if (deviceApprovalStatus && expiresAt && !Number.isNaN(expiresAt.getTime())) {
                deviceApprovalStatus.textContent = `Onay bekleniyor (son: ${expiresAt.toLocaleTimeString('tr-TR')}).`;
            }
            return;
        }

        if (data.data?.approved && data.data?.token && data.data?.user) {
            await window.electronAPI.store.set('token', data.data.token);
            if (data.data.refreshToken) {
                await window.electronAPI.store.set('refreshToken', data.data.refreshToken);
            }
            await window.electronAPI.store.set('user', data.data.user);
            if (pendingRemember) {
                await window.electronAPI.store.set('remember', true);
            }
            closeDeviceApprovalModal();
            window.electronAPI.navigate('main');
            return;
        }

        showDeviceApprovalError('Onay henüz tamamlanmadı');
    } catch (error) {
        console.error('Device approval check error:', error);
        showDeviceApprovalError('Sunucuya bağlanılamadı.');
    } finally {
        if (showLoading) setLoading(btn, false);
    }
}

// Set loading state
function setLoading(button, loading) {
    if (!button) return;
    
    const btnText = button.querySelector('.btn-text');
    const btnLoader = button.querySelector('.btn-loader');

    if (loading) {
        if (btnText) btnText.classList.add('hidden');
        if (btnLoader) btnLoader.classList.remove('hidden');
        button.disabled = true;
    } else {
        if (btnText) btnText.classList.remove('hidden');
        if (btnLoader) btnLoader.classList.add('hidden');
        button.disabled = false;
    }
}

// Login form submit
if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        hideError();

        const email = document.getElementById('email').value;
        const password = document.getElementById('password').value;
        const remember = document.getElementById('remember')?.checked;
        const loginBtn = document.getElementById('login-btn');

        setLoading(loginBtn, true);

        try {
            const deviceInfo = await getDeviceInfo();
            const captchaPayload = getCaptchaPayload('login');
            const response = await fetch(`${API_URL}/auth/login`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ email, password, ...deviceInfo, ...captchaPayload })
            });

            const data = await response.json();
            console.log('Login response:', data);

            if (data.success && data.data?.twoFactorRequired && data.data?.twoFactorToken) {
                pendingRemember = !!remember;
                openTwoFactorModal(data.data.twoFactorToken);
                return;
            }

            if (data.success && data.data?.deviceApprovalRequired && data.data?.approvalToken) {
                pendingRemember = !!remember;
                openDeviceApprovalModal(data.data.approvalToken);
                return;
            }

            if (data.success && data.data && data.data.token && data.data.user) {
                // Save token and user data
                await window.electronAPI.store.set('token', data.data.token);
                if (data.data.refreshToken) {
                    await window.electronAPI.store.set('refreshToken', data.data.refreshToken);
                }
                await window.electronAPI.store.set('user', data.data.user);

                if (remember) {
                    await window.electronAPI.store.set('remember', true);
                }
                pendingRemember = false;

                // Navigate to main page
                window.electronAPI.navigate('main');
            } else {
                if (data?.code === 'CAPTCHA_REQUIRED' || data?.code === 'CAPTCHA_INVALID') {
                    loadCaptcha('login');
                }
                showError(data.message || 'Giriş yapılamadı');
            }
        } catch (error) {
            console.error('Login error:', error);
            showError('Sunucuya bağlanılamadı. Lütfen tekrar deneyin.');
        } finally {
            resetCaptcha('login');
            setLoading(loginBtn, false);
        }
    });
}

// Passkey login
const passkeyLoginBtn = document.getElementById('passkey-login-btn');
if (passkeyLoginBtn) {
    passkeyLoginBtn.addEventListener('click', async () => {
        hideError();
        if (!supportsPasskeys()) {
            showError('Passkey desteklenmiyor');
            return;
        }

        const email = document.getElementById('email')?.value.trim();
        if (!email) {
            showError('Passkey için e-posta gerekli');
            return;
        }

        passkeyLoginBtn.disabled = true;
        const originalText = passkeyLoginBtn.textContent;
        passkeyLoginBtn.textContent = 'Passkey bekleniyor...';

        try {
            const optionsResponse = await fetch(`${API_URL}/auth/webauthn/login-options?email=${encodeURIComponent(email)}`);
            const optionsData = await optionsResponse.json();
            if (!optionsData.success || !optionsData.data?.options) {
                showError(optionsData.message || 'Passkey giriş başlatılamadı');
                return;
            }

            const publicKey = decodeRequestOptions(optionsData.data.options);
            const assertion = await navigator.credentials.get({ publicKey });
            if (!assertion) {
                showError('Passkey doğrulaması iptal edildi');
                return;
            }

            const credential = encodeAssertionForServer(assertion);
            const deviceInfo = await getDeviceInfo();

            const response = await fetch(`${API_URL}/auth/webauthn/login`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ email, credential, ...deviceInfo })
            });
            const data = await response.json();

            if (data.success && data.data?.deviceApprovalRequired && data.data?.approvalToken) {
                openDeviceApprovalModal(data.data.approvalToken);
                return;
            }

            if (data.success && data.data?.token && data.data?.user) {
                await window.electronAPI.store.set('token', data.data.token);
                if (data.data.refreshToken) {
                    await window.electronAPI.store.set('refreshToken', data.data.refreshToken);
                }
                await window.electronAPI.store.set('user', data.data.user);
                const remember = document.getElementById('remember')?.checked;
                if (remember) {
                    await window.electronAPI.store.set('remember', true);
                }
                window.electronAPI.navigate('main');
                return;
            }

            showError(data.message || 'Passkey giriş başarısız');
        } catch (error) {
            console.error('Passkey login error:', error);
            showError('Passkey giriş başarısız');
        } finally {
            passkeyLoginBtn.disabled = false;
            passkeyLoginBtn.textContent = originalText;
        }
    });
}

// Multi-step registration wizard
if (registerForm) {
    const registerState = {
        step: 1,
        email: '',
        birthDate: '',
        verificationId: '',
        registrationToken: ''
    };
    const stepDescriptions = {
        1: 'Önce e-posta adresinizi doğrulayalım.',
        2: 'E-postanıza gelen 6 haneli kodu girin.',
        3: 'Hesabınızı koruyacak güçlü bir şifre oluşturun.',
        4: 'Profil bilgilerinizi ve doğum tarihinizi tamamlayın.',
        5: 'Son dokunuş: bir avatar seçin veya bu adımı atlayın.'
    };
    const captchaModal = document.getElementById('register-captcha-modal');
    const captchaModalError = document.getElementById('register-captcha-error');
    const avatarInput = document.getElementById('register-avatar-input');
    const avatarPreview = document.getElementById('register-avatar-preview');
    const usernameInput = document.getElementById('username');
    const usernameFeedback = document.getElementById('username-feedback');
    const defaultAvatarSrc = avatarPreview?.getAttribute('src') || '../../assets/images/default-avatar.svg';
    let usernameCheckTimer = null;
    let usernameCheckController = null;
    let checkedUsername = '';
    let checkedUsernameAvailable = null;

    const getRegistrationAge = (birthDate) => {
        const match = String(birthDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!match) return null;
        const today = new Date();
        const year = Number(match[1]);
        const month = Number(match[2]);
        const day = Number(match[3]);
        const parsed = new Date(year, month - 1, day);
        if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) return null;
        let age = today.getFullYear() - year;
        if (today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day)) age -= 1;
        return age;
    };

    const blockUnderageRegistration = async () => {
        closeRegistrationCaptcha();
        if (window.location.protocol !== 'file:') {
            document.cookie = 'aethrowire_age_blocked=1; Max-Age=315360000; Path=/; SameSite=Lax';
        } else {
            await window.electronAPI.store.set('ageBlocked', true);
        }
        window.electronAPI.navigate('age-restricted');
    };

    const birthDateInput = document.getElementById('birthDate');
    if (birthDateInput) {
        birthDateInput.max = new Date().toISOString().slice(0, 10);
        birthDateInput.addEventListener('change', () => {
            const age = getRegistrationAge(birthDateInput.value);
            if (age !== null && age >= 0 && age < 16) blockUnderageRegistration();
        });
    }

    (async () => {
        const cookieBlocked = window.location.protocol !== 'file:'
            && document.cookie.split(';').some((part) => part.trim() === 'aethrowire_age_blocked=1');
        const storedBlocked = window.location.protocol === 'file:'
            ? await window.electronAPI.store.get('ageBlocked')
            : false;
        if (cookieBlocked || storedBlocked === true) window.electronAPI.navigate('age-restricted');
    })();

    const setUsernameFeedback = (message = '', type = '') => {
        if (usernameFeedback) {
            usernameFeedback.textContent = message;
            usernameFeedback.classList.toggle('hidden', !message);
            usernameFeedback.classList.toggle('error', type === 'error');
            usernameFeedback.classList.toggle('success', type === 'success');
        }
        usernameInput?.classList.toggle('field-invalid', type === 'error');
        usernameInput?.classList.toggle('field-valid', type === 'success');
        if (usernameInput) {
            if (type === 'error') usernameInput.setAttribute('aria-invalid', 'true');
            else usernameInput.removeAttribute('aria-invalid');
        }
    };

    const checkUsernameAvailability = async () => {
        const username = usernameInput?.value.trim() || '';
        if (!usernameInput?.checkValidity()) {
            setUsernameFeedback(
                username ? 'Kullanıcı adı 3-50 karakter olmalı ve yalnızca harf/rakam içermelidir.' : '',
                username ? 'error' : ''
            );
            return false;
        }
        if (username === checkedUsername && checkedUsernameAvailable !== null) {
            setUsernameFeedback(
                checkedUsernameAvailable ? 'Kullanıcı adı uygun.' : 'Bu kullanıcı adı zaten kullanılıyor.',
                checkedUsernameAvailable ? 'success' : 'error'
            );
            return checkedUsernameAvailable;
        }

        usernameCheckController?.abort();
        const controller = new AbortController();
        usernameCheckController = controller;
        setUsernameFeedback('Kullanıcı adı kontrol ediliyor…');

        try {
            const response = await fetch(`${API_URL}/auth/username-availability?username=${encodeURIComponent(username)}`, {
                signal: controller.signal,
                cache: 'no-store'
            });
            const data = await response.json();
            if (usernameInput?.value.trim() !== username) return null;
            if (!response.ok || !data.success || typeof data.data?.available !== 'boolean') {
                setUsernameFeedback('Kullanıcı adı şu anda kontrol edilemedi. Kayıt sırasında yeniden denenecek.');
                return null;
            }

            checkedUsername = username;
            checkedUsernameAvailable = data.data.available;
            setUsernameFeedback(
                checkedUsernameAvailable ? 'Kullanıcı adı uygun.' : 'Bu kullanıcı adı zaten kullanılıyor.',
                checkedUsernameAvailable ? 'success' : 'error'
            );
            return checkedUsernameAvailable;
        } catch (error) {
            if (error.name !== 'AbortError') {
                console.warn('Username availability check failed:', error);
                setUsernameFeedback('Kullanıcı adı şu anda kontrol edilemedi. Kayıt sırasında yeniden denenecek.');
            }
            return null;
        } finally {
            if (usernameCheckController === controller) usernameCheckController = null;
        }
    };

    const showRegisterStep = (step) => {
        registerState.step = step;
        hideError();
        document.querySelectorAll('[data-register-step]').forEach((section) => {
            const isActive = Number(section.dataset.registerStep) === step;
            section.hidden = !isActive;
            section.classList.toggle('active', isActive);
        });
        document.querySelectorAll('[data-progress-step]').forEach((item) => {
            const itemStep = Number(item.dataset.progressStep);
            item.classList.toggle('active', itemStep === step);
            item.classList.toggle('completed', itemStep < step);
        });
        const description = document.getElementById('register-step-description');
        if (description) description.textContent = stepDescriptions[step] || '';
        document.querySelector(`[data-register-step="${step}"] input:not([type="file"])`)?.focus();
    };

    const closeRegistrationCaptcha = () => {
        captchaModal?.classList.add('hidden');
        captchaModalError?.classList.add('hidden');
        resetCaptcha('register');
    };

    const openRegistrationCaptcha = async () => {
        hideError();
        captchaModalError?.classList.add('hidden');
        captchaModal?.classList.remove('hidden');
        await loadCaptcha('register');
    };

    const validateEmailStep = () => {
        const emailInput = document.getElementById('email');
        if (!emailInput?.checkValidity()) {
            showError('Geçerli bir e-posta adresi girin');
            emailInput?.focus();
            return false;
        }
        if (!document.getElementById('terms')?.checked) {
            showError('Devam etmek için kullanım şartlarını kabul etmelisiniz');
            return false;
        }
        registerState.email = emailInput.value.trim().toLowerCase();
        return true;
    };

    document.getElementById('request-email-code-btn')?.addEventListener('click', () => {
        if (validateEmailStep()) openRegistrationCaptcha();
    });

    document.getElementById('resend-register-code-btn')?.addEventListener('click', openRegistrationCaptcha);
    document.getElementById('close-register-captcha')?.addEventListener('click', closeRegistrationCaptcha);
    document.getElementById('cancel-register-captcha')?.addEventListener('click', closeRegistrationCaptcha);
    captchaModal?.addEventListener('click', (event) => {
        if (event.target === captchaModal) closeRegistrationCaptcha();
    });

    document.getElementById('send-email-code-btn')?.addEventListener('click', async () => {
        if (!registerState.email && !validateEmailStep()) return;
        const captchaPayload = getCaptchaPayload('register');
        if (captchaStates.register?.provider === 'hcaptcha' && !captchaPayload.captchaToken) {
            if (captchaModalError) {
                captchaModalError.textContent = 'Lütfen “Ben bir insanım” kutusunu işaretleyin.';
                captchaModalError.classList.remove('hidden');
            }
            return;
        }
        const sendButton = document.getElementById('send-email-code-btn');
        setLoading(sendButton, true);

        try {
            const response = await fetch(`${API_URL}/auth/registration-email/send`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: registerState.email,
                    ...captchaPayload
                })
            });
            const data = await response.json();
            if (!data.success || !data.data?.verificationId) {
                if (data?.code === 'UNDERAGE_BLOCKED') {
                    await blockUnderageRegistration();
                    return;
                }
                if (data?.code === 'CAPTCHA_INVALID') {
                    if (captchaModalError) {
                        captchaModalError.textContent = data.message || 'Doğrulama başarısız';
                        captchaModalError.classList.remove('hidden');
                    }
                    await loadCaptcha('register');
                    return;
                }
                closeRegistrationCaptcha();
                showError(data.message || 'Doğrulama kodu gönderilemedi');
                return;
            }

            registerState.verificationId = data.data.verificationId;
            registerState.registrationToken = '';
            const emailSummary = document.getElementById('register-email-summary');
            if (emailSummary) emailSummary.textContent = registerState.email;
            closeRegistrationCaptcha();
            showRegisterStep(2);
        } catch (error) {
            console.error('Registration code send error:', error);
            closeRegistrationCaptcha();
            showError('Sunucuya bağlanılamadı. Lütfen tekrar deneyin.');
        } finally {
            setLoading(sendButton, false);
        }
    });

    document.getElementById('verify-email-btn')?.addEventListener('click', async () => {
        hideError();
        const codeInput = document.getElementById('registration-code');
        const code = codeInput?.value.trim() || '';
        if (!/^\d{6}$/.test(code)) {
            showError('6 haneli doğrulama kodunu girin');
            codeInput?.focus();
            return;
        }

        const verifyButton = document.getElementById('verify-email-btn');
        setLoading(verifyButton, true);
        try {
            const response = await fetch(`${API_URL}/auth/registration-email/verify`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: registerState.email,
                    code,
                    verificationId: registerState.verificationId
                })
            });
            const data = await response.json();
            if (!data.success || !data.data?.registrationToken) {
                if (data?.code === 'UNDERAGE_BLOCKED') {
                    await blockUnderageRegistration();
                    return;
                }
                showError(data.message || 'Kod doğrulanamadı');
                return;
            }
            registerState.registrationToken = data.data.registrationToken;
            showRegisterStep(3);
        } catch (error) {
            console.error('Registration code verify error:', error);
            showError('Sunucuya bağlanılamadı. Lütfen tekrar deneyin.');
        } finally {
            setLoading(verifyButton, false);
        }
    });

    document.getElementById('change-register-email-btn')?.addEventListener('click', () => {
        registerState.email = '';
        registerState.birthDate = '';
        registerState.verificationId = '';
        registerState.registrationToken = '';
        const codeInput = document.getElementById('registration-code');
        if (codeInput) codeInput.value = '';
        showRegisterStep(1);
    });

    document.getElementById('password-next-btn')?.addEventListener('click', () => {
        hideError();
        const password = document.getElementById('password')?.value || '';
        const confirmPassword = document.getElementById('confirmPassword')?.value || '';
        const strength = validatePasswordStrength(password);
        if (!strength.valid) {
            showError(strength.message);
            return;
        }
        if (password !== confirmPassword) {
            showError('Şifreler eşleşmiyor');
            return;
        }
        showRegisterStep(4);
    });

    usernameInput?.addEventListener('input', () => {
        checkedUsername = '';
        checkedUsernameAvailable = null;
        usernameCheckController?.abort();
        clearTimeout(usernameCheckTimer);

        const username = usernameInput.value.trim();
        if (!username) {
            setUsernameFeedback();
            return;
        }
        if (!usernameInput.checkValidity()) {
            setUsernameFeedback('Kullanıcı adı 3-50 karakter olmalı ve yalnızca harf/rakam içermelidir.', 'error');
            return;
        }
        setUsernameFeedback();
        usernameCheckTimer = setTimeout(checkUsernameAvailability, 450);
    });

    usernameInput?.addEventListener('blur', () => {
        clearTimeout(usernameCheckTimer);
        if (usernameInput.value.trim()) checkUsernameAvailability();
    });

    document.getElementById('profile-next-btn')?.addEventListener('click', async () => {
        hideError();
        const displayNameInput = document.getElementById('displayName');
        const birthDateInput = document.getElementById('birthDate');
        if (!usernameInput?.checkValidity()) {
            setUsernameFeedback('Kullanıcı adı 3-50 karakter olmalı ve yalnızca harf/rakam içermelidir.', 'error');
            usernameInput?.focus();
            return;
        }
        clearTimeout(usernameCheckTimer);
        const usernameAvailable = await checkUsernameAvailability();
        if (usernameAvailable === false) {
            usernameInput.focus();
            return;
        }
        if (!displayNameInput?.value.trim()) {
            showError('Görünen adınızı girin');
            displayNameInput?.focus();
            return;
        }
        const age = getRegistrationAge(birthDateInput?.value);
        if (age === null || age < 0 || age > 120) {
            showError('Geçerli bir doğum tarihi girin');
            birthDateInput?.focus();
            return;
        }
        if (age < 16) {
            await blockUnderageRegistration();
            return;
        }
        registerState.birthDate = birthDateInput.value;
        showRegisterStep(5);
    });

    document.querySelectorAll('[data-register-back]').forEach((button) => {
        button.addEventListener('click', () => showRegisterStep(Number(button.dataset.registerBack)));
    });

    avatarInput?.addEventListener('change', () => {
        hideError();
        const file = avatarInput.files?.[0];
        if (!file) {
            if (avatarPreview) avatarPreview.src = defaultAvatarSrc;
            return;
        }
        if (file.size > 10 * 1024 * 1024) {
            avatarInput.value = '';
            if (avatarPreview) avatarPreview.src = defaultAvatarSrc;
            showError('Avatar dosyası en fazla 10 MB olabilir');
            return;
        }
        const reader = new FileReader();
        reader.addEventListener('load', () => {
            if (avatarPreview) avatarPreview.src = String(reader.result || defaultAvatarSrc);
        });
        reader.readAsDataURL(file);
    });

    document.getElementById('skip-avatar-btn')?.addEventListener('click', () => {
        if (avatarInput) avatarInput.value = '';
        if (avatarPreview) avatarPreview.src = defaultAvatarSrc;
    });

    document.getElementById('terms-link')?.addEventListener('click', (event) => {
        if (window.location.protocol !== 'file:') return;
        event.preventDefault();
        window.electronAPI.openExternal('https://aethrowire.com/terms');
    });

    registerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        hideError();

        if (!registerState.registrationToken) {
            showRegisterStep(1);
            showError('Kayıt oturumunun süresi doldu. E-posta adresinizi yeniden doğrulayın.');
            return;
        }

        const registerBtn = document.getElementById('register-btn');
        setLoading(registerBtn, true);

        try {
            const deviceInfo = await getDeviceInfo();
            const response = await fetch(`${API_URL}/auth/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    username: document.getElementById('username').value.trim(),
                    displayName: document.getElementById('displayName').value.trim(),
                    email: registerState.email,
                    birthDate: registerState.birthDate,
                    password: document.getElementById('password').value,
                    registrationToken: registerState.registrationToken,
                    ...deviceInfo
                })
            });
            const data = await response.json();
            if (!data.success || !data.data?.token || !data.data?.user) {
                if (data?.code === 'UNDERAGE_BLOCKED') {
                    await blockUnderageRegistration();
                    return;
                }
                if (data?.code === 'USERNAME_TAKEN') {
                    checkedUsername = usernameInput?.value.trim() || '';
                    checkedUsernameAvailable = false;
                    showRegisterStep(4);
                    setUsernameFeedback(data.message || 'Bu kullanıcı adı zaten kullanılıyor.', 'error');
                    usernameInput?.focus();
                    return;
                }
                if (data?.code === 'EMAIL_VERIFICATION_REQUIRED' || data?.code === 'EMAIL_IN_USE') {
                    showRegisterStep(1);
                }
                showError(data.message || 'Kayıt yapılamadı');
                return;
            }

            let user = data.data.user;
            const avatarFile = avatarInput?.files?.[0];
            if (avatarFile) {
                try {
                    const formData = new FormData();
                    formData.append('avatar', avatarFile);
                    const avatarResponse = await fetch(`${API_URL}/users/me/avatar`, {
                        method: 'POST',
                        headers: { Authorization: `Bearer ${data.data.token}` },
                        body: formData
                    });
                    const avatarData = await avatarResponse.json();
                    if (avatarData.success && avatarData.data?.avatarUrl) {
                        user = { ...user, avatarUrl: avatarData.data.avatarUrl };
                    }
                } catch (avatarError) {
                    // The account already exists; avatar can safely be retried from settings.
                    console.warn('Registration avatar upload failed:', avatarError);
                }
            }

            await window.electronAPI.store.set('token', data.data.token);
            if (data.data.refreshToken) {
                await window.electronAPI.store.set('refreshToken', data.data.refreshToken);
            }
            await window.electronAPI.store.set('user', user);
            window.electronAPI.navigate('main');
        } catch (error) {
            console.error('Register error:', error);
            showError('Sunucuya bağlanılamadı. Lütfen tekrar deneyin.');
        } finally {
            setLoading(registerBtn, false);
        }
    });

    showRegisterStep(1);
}

// Check for saved theme
async function initTheme() {
    try {
        const theme = await window.electronAPI.store.get('theme') || 'dark';
        const themeLink = document.getElementById('theme-style');
        if (themeLink) {
            themeLink.href = `../css/themes/${theme}.css?v=20260726.7`;
        }
    } catch (error) {
        console.error('Theme init error:', error);
    }
}

// ==================== Forgot Password ====================

const forgotModal = document.getElementById('forgot-modal');
const forgotForm = document.getElementById('forgot-form');
const forgotPasswordLink = document.querySelector('.forgot-password');
const closeForgotModalBtn = document.getElementById('close-forgot-modal');
const backToLoginBtn = document.getElementById('back-to-login');
const forgotErrorMessage = document.getElementById('forgot-error-message');
const forgotSuccessMessage = document.getElementById('forgot-success-message');
const forgotRequestStep = document.getElementById('forgot-request-step');
const forgotResetStep = document.getElementById('forgot-reset-step');
const forgotModalDescription = document.getElementById('forgot-modal-description');
const resetForm = document.getElementById('reset-form');
const resetErrorMessage = document.getElementById('reset-error-message');

function showForgotRequestStep() {
    forgotRequestStep?.classList.remove('hidden');
    forgotResetStep?.classList.add('hidden');
    if (forgotModalDescription) {
        forgotModalDescription.textContent = 'E-posta adresinizi girin, size tek kullanımlık bir sıfırlama kodu gönderelim.';
    }
    forgotSuccessMessage?.classList.add('hidden');
    resetErrorMessage?.classList.add('hidden');
}

function showForgotResetStep(message) {
    forgotRequestStep?.classList.add('hidden');
    forgotResetStep?.classList.remove('hidden');
    if (forgotModalDescription) {
        forgotModalDescription.textContent = 'E-postanıza gelen kodu ve yeni şifrenizi girin.';
    }
    if (forgotSuccessMessage) {
        forgotSuccessMessage.textContent = message || 'Sıfırlama kodu e-posta adresinize gönderildi.';
        forgotSuccessMessage.classList.remove('hidden');
    }
    document.getElementById('reset-token')?.focus();
}

// Open forgot password modal
if (forgotPasswordLink) {
    forgotPasswordLink.addEventListener('click', (e) => {
        e.preventDefault();
        if (forgotModal) {
            forgotModal.classList.remove('hidden');
        }
        showForgotRequestStep();
        loadCaptcha('forgot');
    });
}

// Close forgot password modal
function closeForgotModal() {
    if (forgotModal) {
        forgotModal.classList.add('hidden');
        if (forgotForm) forgotForm.reset();
        if (resetForm) resetForm.reset();
        if (forgotErrorMessage) forgotErrorMessage.classList.add('hidden');
        if (forgotSuccessMessage) forgotSuccessMessage.classList.add('hidden');
        if (resetErrorMessage) resetErrorMessage.classList.add('hidden');
        showForgotRequestStep();
    }
}

if (closeForgotModalBtn) {
    closeForgotModalBtn.addEventListener('click', closeForgotModal);
}

if (backToLoginBtn) {
    backToLoginBtn.addEventListener('click', (e) => {
        e.preventDefault();
        closeForgotModal();
    });
}

if (closeTwofaModalBtn) {
    closeTwofaModalBtn.addEventListener('click', closeTwoFactorModal);
}

if (twofaModal) {
    twofaModal.addEventListener('click', (e) => {
        if (e.target === twofaModal) {
            closeTwoFactorModal();
        }
    });
}

if (closeDeviceApprovalBtn) {
    closeDeviceApprovalBtn.addEventListener('click', closeDeviceApprovalModal);
}

if (deviceApprovalModal) {
    deviceApprovalModal.addEventListener('click', (e) => {
        if (e.target === deviceApprovalModal) {
            closeDeviceApprovalModal();
        }
    });
}

// Close modal on overlay click
if (forgotModal) {
    forgotModal.addEventListener('click', (e) => {
        if (e.target === forgotModal) {
            closeForgotModal();
        }
    });
}

// Forgot password form submit
if (forgotForm) {
    forgotForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        if (forgotErrorMessage) forgotErrorMessage.classList.add('hidden');
        if (forgotSuccessMessage) forgotSuccessMessage.classList.add('hidden');

        const email = document.getElementById('forgot-email').value;
        const forgotBtn = document.getElementById('forgot-btn');
        const captchaPayload = getCaptchaPayload('forgot');

        setLoading(forgotBtn, true);

        try {
            const response = await fetch(`${API_URL}/auth/forgot-password`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ email, ...captchaPayload })
            });

            const data = await response.json();
            console.log('Forgot password response:', data);

            if (data.success) {
                showForgotResetStep(data.message || 'Şifre sıfırlama kodu e-posta adresinize gönderildi.');
                forgotForm.reset();
            } else {
                if (forgotErrorMessage) {
                    forgotErrorMessage.textContent = data.message || 'Bir hata oluştu';
                    forgotErrorMessage.classList.remove('hidden');
                }
                if (data?.code === 'CAPTCHA_REQUIRED' || data?.code === 'CAPTCHA_INVALID') {
                    loadCaptcha('forgot');
                }
            }
        } catch (error) {
            console.error('Forgot password error:', error);
            if (forgotErrorMessage) {
                forgotErrorMessage.textContent = 'Sunucuya bağlanılamadı. Lütfen tekrar deneyin.';
                forgotErrorMessage.classList.remove('hidden');
            }
        } finally {
            resetCaptcha('forgot');
            setLoading(forgotBtn, false);
        }
    });
}

document.getElementById('request-new-reset-code')?.addEventListener('click', () => {
    showForgotRequestStep();
    loadCaptcha('forgot');
    document.getElementById('forgot-email')?.focus();
});

if (resetForm) {
    resetForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        resetErrorMessage?.classList.add('hidden');
        forgotSuccessMessage?.classList.add('hidden');

        const token = document.getElementById('reset-token')?.value.trim() || '';
        const password = document.getElementById('reset-password')?.value || '';
        const confirmPassword = document.getElementById('reset-confirm-password')?.value || '';
        const strength = validatePasswordStrength(password);

        if (!token) {
            if (resetErrorMessage) {
                resetErrorMessage.textContent = 'E-postadaki sıfırlama kodunu girin';
                resetErrorMessage.classList.remove('hidden');
            }
            return;
        }
        if (!strength.valid) {
            if (resetErrorMessage) {
                resetErrorMessage.textContent = strength.message;
                resetErrorMessage.classList.remove('hidden');
            }
            return;
        }
        if (password !== confirmPassword) {
            if (resetErrorMessage) {
                resetErrorMessage.textContent = 'Şifreler eşleşmiyor';
                resetErrorMessage.classList.remove('hidden');
            }
            return;
        }

        const resetButton = document.getElementById('reset-btn');
        setLoading(resetButton, true);
        try {
            const response = await fetch(`${API_URL}/auth/reset-password`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token, password })
            });
            const data = await response.json();
            if (!data.success) {
                if (resetErrorMessage) {
                    resetErrorMessage.textContent = data.message || 'Şifre değiştirilemedi';
                    resetErrorMessage.classList.remove('hidden');
                }
                return;
            }

            resetForm.reset();
            forgotResetStep?.classList.add('hidden');
            if (forgotModalDescription) forgotModalDescription.textContent = 'Şifreniz başarıyla değiştirildi.';
            if (forgotSuccessMessage) {
                forgotSuccessMessage.textContent = data.message || 'Şifreniz başarıyla değiştirildi. Şimdi giriş yapabilirsiniz.';
                forgotSuccessMessage.classList.remove('hidden');
            }
        } catch (error) {
            console.error('Password reset error:', error);
            if (resetErrorMessage) {
                resetErrorMessage.textContent = 'Sunucuya bağlanılamadı. Lütfen tekrar deneyin.';
                resetErrorMessage.classList.remove('hidden');
            }
        } finally {
            setLoading(resetButton, false);
        }
    });
}

// Two-factor form submit
if (twofaForm) {
    twofaForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        hideTwofaError();

        const code = document.getElementById('twofa-code-input')?.value.trim();
        const submitBtn = document.getElementById('twofa-submit-btn');

        if (!pendingTwoFactorToken) {
            showTwofaError('2FA oturumu bulunamadı');
            return;
        }

        if (!code) {
            showTwofaError('Kod gerekli');
            return;
        }

        setLoading(submitBtn, true);

        try {
            const response = await fetch(`${API_URL}/auth/2fa/verify`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ twoFactorToken: pendingTwoFactorToken, code })
            });

            const data = await response.json();
            if (data.success && data.data?.deviceApprovalRequired && data.data?.approvalToken) {
                closeTwoFactorModal();
                openDeviceApprovalModal(data.data.approvalToken);
                return;
            }

            if (data.success && data.data?.token && data.data?.user) {
                await window.electronAPI.store.set('token', data.data.token);
                if (data.data.refreshToken) {
                    await window.electronAPI.store.set('refreshToken', data.data.refreshToken);
                }
                await window.electronAPI.store.set('user', data.data.user);
                if (pendingRemember) {
                    await window.electronAPI.store.set('remember', true);
                }
                pendingRemember = false;
                closeTwoFactorModal();
                window.electronAPI.navigate('main');
            } else {
                showTwofaError(data.message || '2FA doğrulaması başarısız');
            }
        } catch (error) {
            console.error('2FA verify error:', error);
            showTwofaError('Sunucuya bağlanılamadı. Lütfen tekrar deneyin.');
        } finally {
            setLoading(submitBtn, false);
        }
    });
}

if (deviceApprovalForm) {
    deviceApprovalForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        hideDeviceApprovalError();
        await checkDeviceApproval(true);
    });
}

// Initialize
initTheme();
