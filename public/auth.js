const authForm = document.getElementById('authForm');
const authMessage = document.getElementById('authMessage');

if (authForm) {
    authForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        authMessage.textContent = '';
        const submitButton = authForm.querySelector('button[type="submit"]');
        submitButton.disabled = true;
        submitButton.classList.add('is-loading');

        const mode = authForm.dataset.mode;
        const payload = {
            email: document.getElementById('email').value.trim(),
            password: document.getElementById('password').value
        };
        if (mode === 'signup') {
            payload.name = document.getElementById('name').value.trim();
        }

        try {
            const response = await fetch(`/api/auth/${mode}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Unable to continue.');
            window.location.assign('/');
        } catch (error) {
            authMessage.textContent = error.message || 'Unable to connect. Please try again.';
            authMessage.classList.add('is-visible');
        } finally {
            submitButton.disabled = false;
            submitButton.classList.remove('is-loading');
        }
    });
}
