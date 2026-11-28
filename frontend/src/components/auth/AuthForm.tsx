import { useState, type ReactNode } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useForm, type FieldValues, type Path, type Resolver } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { ZodType } from 'zod'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Spinner } from '@/components/ui/Spinner'
import { ApiError, authRequest } from '@/lib/api'
import { useAuth } from '@/stores/auth'
import { safeNext } from '@/lib/nav'

export interface FieldDef<T> {
  name: Path<T>
  label: string
  type: string
  autoComplete: string
}

interface Props<T extends FieldValues> {
  kind: 'login' | 'register'
  subtitle: string
  submitLabel: string
  schema: ZodType<T>
  fields: FieldDef<T>[]
  footer: ReactNode
}

export function AuthForm<T extends FieldValues>({
  kind,
  subtitle,
  submitLabel,
  schema,
  fields,
  footer,
}: Props<T>) {
  const status = useAuth((s) => s.status)
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<T>({ resolver: zodResolver(schema as never) as unknown as Resolver<T> })

  if (status === 'authed') return <Navigate to={safeNext(params.get('next'))} replace />

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      await authRequest(kind, values as Record<string, string>)
      navigate(safeNext(params.get('next')), { replace: true })
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'invalid_credentials') {
          setFormError('Incorrect email or password')
          return
        }
        if (err.code === 'validation_error' && err.fields) {
          let mapped = false
          for (const [name, message] of Object.entries(err.fields)) {
            if (fields.some((f) => f.name === name)) {
              setError(name as Path<T>, { message })
              mapped = true
            }
          }
          if (mapped) return
        }
        setFormError(err.message)
        return
      }
      setFormError('Could not reach the server. Please try again.')
    }
  })

  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg px-4 py-8">
      <div className="w-full max-w-[400px] rounded-2xl border border-border bg-surface p-8">
        <h1 className="text-2xl font-semibold text-primary">Chatter</h1>
        <p className="mb-6 mt-1 text-sm text-muted">{subtitle}</p>
        <form onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-4">
          {formError && (
            <p role="alert" className="rounded-xl bg-composer px-3 py-2 text-sm text-danger">
              {formError}
            </p>
          )}
          {fields.map((f) => (
            <Input
              key={f.name}
              label={f.label}
              type={f.type}
              autoComplete={f.autoComplete}
              error={errors[f.name]?.message as string | undefined}
              {...register(f.name)}
            />
          ))}
          <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? (
              <Spinner className="h-4 w-4 text-on-primary" label="Submitting" />
            ) : (
              submitLabel
            )}
          </Button>
        </form>
        <p className="mt-6 text-center text-sm text-muted">{footer}</p>
      </div>
    </div>
  )
}
