import { AlertTriangleIcon, ShieldAlertIcon } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field"
import { Switch } from "@/components/ui/switch"

type ForceUpdateCardProps = {
  version: string
  enabled: boolean
  pending: boolean
  onChange: (enabled: boolean) => void
}

export function ForceUpdateCard({
  version,
  enabled,
  pending,
  onChange,
}: ForceUpdateCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldAlertIcon />
          强制更新
        </CardTitle>
        <CardDescription>
          只作用于当前最新版本 v{version}，新版本发布后自动恢复为非强制。
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <FieldLabel htmlFor="force-update">
          <Field orientation="horizontal">
            <FieldContent>
              <FieldTitle>要求用户立即更新</FieldTitle>
              <FieldDescription>
                开启后 App 会收到 forceUpdate: true，更新弹窗不可取消。
              </FieldDescription>
            </FieldContent>
            <Switch
              id="force-update"
              checked={enabled}
              disabled={pending}
              onCheckedChange={onChange}
            />
          </Field>
        </FieldLabel>
        {enabled ? (
          <Alert variant="destructive">
            <AlertTriangleIcon />
            <AlertTitle>当前为强制更新</AlertTitle>
            <AlertDescription>
              所有打开旧版本的用户都会被要求安装 v{version}。
            </AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  )
}
