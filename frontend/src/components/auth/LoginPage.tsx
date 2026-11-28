import { Link } from 'react-router-dom'
import { AuthForm } from './AuthForm'
import { loginSchema, type LoginValues } from '@/lib/schemas'

export default function LoginPage() {
  return (
    <AuthForm<LoginValues>
      kind="login"
      subtitle="Sign in to continue"
      submitLabel="Sign in"
      schema={loginSchema}
      fields={[
        { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' },
        { name: 'password', label: 'Password', type: 'password', autoComplete: 'current-password' },
      ]}
      footer={
        <>
          New here?{' '}
          <Link to="/register" className="font-medium text-primary hover:text-primary-strong">
            Create an account
          </Link>
        </>
      }
    />
  )
}
