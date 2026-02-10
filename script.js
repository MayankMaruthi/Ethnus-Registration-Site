'use strict';

// ===== Helpers =====
const byId = (id) => document.getElementById(id);

function showToast(message) {
    const toast = byId('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.remove('hidden');
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(() => toast.classList.add('hidden'), 3000);
}

function safeEmail(email) {
    return String(email || '').trim().toLowerCase();
}

function normalizePhone(p) {
    const cleaned = String(p || '').replace(/[^\d+]/g, '').trim();
    const digitsOnly = cleaned.replace(/\D/g, '');
    // If user typed 10 digits without country code, assume India (+91)
    if (!cleaned.startsWith('+') && digitsOnly.length === 10) return `+91${digitsOnly}`;
    return cleaned;
}

function generateOtp() {
    return String(Math.floor(100000 + Math.random() * 900000));
}

// ===== LocalStorage keys =====
const USERS_KEY = 'ethnus_users';
const PENDING_KEY = 'ethnus_pending';

function getUsers() {
    try {
        return JSON.parse(localStorage.getItem(USERS_KEY) || '[]');
    } catch {
        return [];
    }
}

function setUsers(users) {
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

function getPending() {
    try {
        return JSON.parse(localStorage.getItem(PENDING_KEY) || 'null');
    } catch {
        return null;
    }
}

function setPending(pending) {
    if (!pending) localStorage.removeItem(PENDING_KEY);
    else localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
}

// ===== Stepper =====
const regForm = byId('regForm');
const stepFill = byId('stepFill');
const stepFieldsets = regForm ? Array.from(regForm.querySelectorAll('fieldset[data-step]')) : [];

function setStep(n) {
    stepFieldsets.forEach((fs) => {
        fs.classList.toggle('hidden', String(fs.dataset.step) !== String(n));
    });
    if (stepFill) {
        stepFill.style.width = n === 1 ? '33%' : n === 2 ? '66%' : '100%';
    }
}

// ===== Validation =====
function validateStep1() {
    const fullName = byId('fullName')?.value.trim() || '';
    const phone = normalizePhone(byId('phone')?.value || '');
    const email = byId('email')?.value.trim() || '';
    const password = byId('password')?.value || '';
    const role = byId('role')?.value || '';

    if (fullName.length < 2) return showToast('Enter your full name.'), false;
    if (phone.replace(/\D/g, '').length < 8) return showToast('Enter a valid phone number.'), false;
    if (!/^\S+@\S+\.\S+$/.test(email)) return showToast('Enter a valid email address.'), false;
    if (password.length < 8) return showToast('Password must be at least 8 characters.'), false;
    if (!role) return showToast('Select a role.'), false;

    // write normalized phone back
    const phoneEl = byId('phone');
    if (phoneEl) phoneEl.value = phone;

    return true;
}

function validateStep2() {
    const track = byId('track')?.value || '';
    const location = byId('location')?.value.trim() || '';
    const experience = byId('experience')?.value || '';
    const agree = Boolean(byId('agree')?.checked);

    if (!track) return showToast('Select a track.'), false;
    if (location.length < 2) return showToast('Enter a city.'), false;
    if (!experience) return showToast('Select experience.'), false;
    if (!agree) return showToast('You must agree before continuing.'), false;

    return true;
}

function validateStep3() {
    const otp = byId('otp')?.value.trim() || '';
    if (!/^\d{6}$/.test(otp)) return showToast('Enter the 6-digit code.'), false;
    return true;
}

// ===== Step navigation buttons =====
byId('next1')?.addEventListener('click', () => {
    if (!validateStep1()) return;
    setStep(2);
});

byId('back2')?.addEventListener('click', () => setStep(1));
byId('back3')?.addEventListener('click', () => setStep(2));

// ===== Generate OTP (frontend-only) =====
byId('next2')?.addEventListener('click', () => {
    if (!validateStep2()) return;

    const payload = {
        fullName: byId('fullName')?.value.trim() || '',
        phone: normalizePhone(byId('phone')?.value || ''),
        email: safeEmail(byId('email')?.value || ''),
        password: byId('password')?.value || '',
        role: byId('role')?.value || '',
        track: byId('track')?.value || '',
        location: byId('location')?.value.trim() || '',
        experience: byId('experience')?.value || '',
    };

    const users = getUsers();
    if (users.some(u => safeEmail(u.email) === payload.email)) {
        showToast('This email is already registered. Please log in.');
        window.location.hash = '#login';
        return;
    }

    const otp = generateOtp();
    const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes
    setPending({ payload, otp, expiresAt });

    const otpNotice = byId('otpNotice');
    if (otpNotice) {
        otpNotice.textContent = `We sent a 6-digit verification code to ${payload.email}. (Demo OTP: ${otp})`;
    }

    showToast('Verification code generated (demo).');
    setStep(3);
});

// ===== Register submit =====
regForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!validateStep3()) return;

    const otpInput = byId('otp')?.value.trim() || '';
    const email = safeEmail(byId('email')?.value || '');

    const pending = getPending();
    if (!pending?.payload || !pending?.otp) {
        showToast('No pending registration found. Please request a new code.');
        setStep(2);
        return;
    }

    if (Date.now() > Number(pending.expiresAt || 0)) {
        showToast('Code expired. Please request a new code.');
        setPending(null);
        setStep(2);
        return;
    }

    if (safeEmail(pending.payload.email) !== email) {
        showToast('Email mismatch. Please restart registration.');
        setPending(null);
        setStep(1);
        return;
    }

    if (String(pending.otp) !== otpInput) {
        showToast('Invalid code. Please try again.');
        return;
    }

    const users = getUsers();
    users.push({
        id: (crypto?.randomUUID ? crypto.randomUUID() : String(Date.now())),
        fullName: pending.payload.fullName,
        phone: pending.payload.phone,
        email: pending.payload.email,
        // Demo only: localStorage is not secure for real passwords.
        password: pending.payload.password,
        role: pending.payload.role,
        track: pending.payload.track,
        location: pending.payload.location,
        experience: pending.payload.experience,
        createdAt: new Date().toISOString(),
    });

    setUsers(users);
    setPending(null);

    showToast('Account created. You can now log in.');
    window.location.hash = '#login';
    regForm.reset();
    setStep(1);
});

// ===== Login =====
byId('loginForm')?.addEventListener('submit', (e) => {
    e.preventDefault();

    const email = safeEmail(byId('loginEmail')?.value || '');
    const password = byId('loginPassword')?.value || '';
    const hint = byId('loginHint');
    if (hint) hint.textContent = '';

    const users = getUsers();
    const user = users.find(u => safeEmail(u.email) === email);

    if (!user) {
        if (hint) hint.textContent = 'No account found for that email.';
        showToast('No account found. Please register first.');
        return;
    }

    if (user.password !== password) {
        if (hint) hint.textContent = 'Incorrect password.';
        showToast('Incorrect password.');
        return;
    }

    if (hint) hint.textContent = `Welcome ${user.fullName} (${user.track}).`;
    showToast('Login successful.');
});

// ===== Boot =====
setStep(1);

if (location.protocol === 'file:') {
    showToast('Tip: Use Live Server for best results.');
}