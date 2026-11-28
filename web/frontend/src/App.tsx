import { useEffect, useState } from "react"
import { Loader2Icon, ServerIcon } from "lucide-react"

import { Dashboard } from "@/components/dashboard"
import { LoginPage } from "@/components/login-page"
import { adminApi } from "@/lib/api"

type AuthState =
  | { status: "loading" }
  | { status: "login" }
  | { status: "ready"; username: string }

export default function App() {
  const [auth, setAuth] = useState<AuthState>({ status: "loading" })

  useEffect(() => {
    let active = true
    adminApi
      .session()
      .then((session) => {
        if (active) {
          setAuth({ status: "ready", username: session.username })
        }
      })
      .catch(() => {
        if (active) setAuth({ status: "login" })
      })
    return () => {
      active = false
    }
  }, [])

  if (auth.status === "loading") {
    return <LoadingScreen />
  }
  if (auth.status === "login") {
    return (
      <LoginPage
        onSuccess={() => {
          void adminApi.session().then((session) => {
            setAuth({ status: "ready", username: session.username })
          })
        }}
      />
    )
  }
  return (
    <Dashboard
      username={auth.username}
      onSessionExpired={() => setAuth({ status: "login" })}
    />
  )
}

function LoadingScreen() {
  return (
    <main className="grid min-h-svh place-items-center bg-muted/20">
      <div className="flex flex-col items-center gap-4 text-muted-foreground">
        <div className="relative flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
          <ServerIcon className="size-7" />
          <Loader2Icon className="absolute -right-1 -bottom-1 size-5 animate-spin rounded-full bg-background text-foreground" />
        </div>
        <span className="text-sm font-medium">正在连接版本管理服务</span>
      </div>
    </main>
  )
}
