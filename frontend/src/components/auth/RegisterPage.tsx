import { Link } from 'react-router-dom'
import { AuthForm } from './AuthForm'
import { registerSchema, type RegisterValues } from '@/lib/schemas'

export default function RegisterPage() {
  return (
    <AuthForm<RegisterValues>
      kind="register"
      subtitle="Create your account"
      submitLabel="Create account"
      schema={registerSchema}
      fields={[
        { name: 'display_name', label: 'Name', type: 'text', autoComplete: 'name' },
        { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' },
        { name: 'password', label: 'Password', type: 'password', autoComplete: 'new-password' },
      ]}
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-primary hover:text-primary-strong">
            Sign in
          </Link>
        </>
      }
    />
  )
}
