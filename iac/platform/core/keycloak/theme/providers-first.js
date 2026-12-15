// Match tab order to the layout before slow-loading modules can delay DOMContentLoaded.
document.addEventListener("readystatechange", () => {
    const form = document.getElementById("kc-form");
    const providers = document.getElementById("kc-social-providers");
    const divider = providers?.previousElementSibling;
    if (form && divider?.classList.contains("kc-login-divider")) {
        form.before(providers, divider);
        // Keycloak autofocuses the username even when Google comes first. Keep that focus on errors.
        if (form.querySelector('#username:not([aria-invalid="true"])')) {
            providers.querySelector("#social-google")?.focus({ preventScroll: true });
        }
    }
}, { once: true });
