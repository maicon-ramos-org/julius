"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { signIn } from "@/lib/auth-client";
import { loginDestination } from "@/lib/login-destination";

export default function LoginPage() {
  const callbackUrl = loginDestination(useSearchParams().get("callbackUrl"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const result = await signIn.email({ email: email.trim(), password });
      if (result.error) {
        setError("Não foi possível entrar. Confira seu e-mail e sua senha.");
        return;
      }
      window.location.href = callbackUrl;
    } catch {
      setError("Erro de conexão. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  const inputClass = "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-green-500";
  return <main className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
    <div className="w-full max-w-sm">
      <header className="mb-8 text-center">
        <h1 className="text-3xl font-bold text-green-700">Julius</h1>
        <p className="mt-1 text-gray-600">Painel privado de compras</p>
      </header>
      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-lg font-semibold text-gray-900">Entrar</h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block space-y-1 text-sm font-medium text-gray-700" htmlFor="email">
            <span>E-mail</span>
            <input id="email" type="email" autoComplete="username" value={email}
              onChange={(e) => setEmail(e.target.value)} className={inputClass} required />
          </label>
          <label className="block space-y-1 text-sm font-medium text-gray-700" htmlFor="password">
            <span>Senha</span>
            <input id="password" type="password" autoComplete="current-password" value={password}
              onChange={(e) => setPassword(e.target.value)} className={inputClass} required />
          </label>
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button type="submit" disabled={loading} className="w-full rounded-lg bg-green-700 py-2.5 text-sm font-medium text-white hover:bg-green-800 disabled:opacity-50">
            {loading ? "Carregando..." : "Entrar"}
          </button>
        </form>
        <a href="/" className="mt-4 block text-center text-sm text-green-800 hover:underline">Voltar para as ofertas públicas</a>
      </div>
    </div>
  </main>;
}
