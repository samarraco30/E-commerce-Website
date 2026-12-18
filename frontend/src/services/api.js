import axios from "axios";
import { clearAuthSession } from "../utils/auth";

const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL || "/api",
    headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
    },
});

api.interceptors.request.use((config) => {
    if (config.data instanceof FormData) {
        config.headers.delete("Content-Type");
    }

    const token =
        window.localStorage.getItem("altf4.auth.token") ||
        window.sessionStorage.getItem("altf4.auth.token");

    if (token) {
        config.headers.set("Authorization", `Bearer ${token}`);
    }

    return config;
});

api.interceptors.response.use(
    (response) => response,
    (error) => {
        if (
            error.response?.status === 401 &&
            (error.config?.headers?.get?.("Authorization") ||
                error.config?.headers?.Authorization ||
                error.config?.headers?.authorization)
        ) {
            clearAuthSession();
        }

        return Promise.reject(error);
    },
);

export default api;