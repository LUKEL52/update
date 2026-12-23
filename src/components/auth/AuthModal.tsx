import { useEffect, useState, type FormEvent } from 'react';
import { Button, FormField, Input, Modal, Tabs } from '../ui/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { ApiClientError } from '../../services/apiClient.ts';
import { validateBootstrapAdmin, validateLoginInput } from '../../shared/validation.ts';

export function AuthModal() {
  const {
    authModalOpen,
    authModalMode,
    openAuthModal,
    closeAuthModal,
    bootstrapStatus,
    login,
    bootstrapAdmin,
    refreshBootstrapStatus,
  } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const databaseReady = bootstrapStatus?.databaseConfigured === true;
  const bootstrapAvailable = bootstrapStatus?.bootstrapAvailable === true;

  useEffect(() => {
    if (!authModalOpen) {
      setFieldErrors({});
      setFormError(null);
      setPassword('');
    }
  }, [authModalOpen]);

  const handleLogin = async (event: FormEvent) => {
    event.preventDefault();
    const validated = validateLoginInput({ email, password });
    if (!validated.ok || !validated.value) {
      setFieldErrors(validated.errors);
      setFormError(null);
      return;
    }

    setFieldErrors({});
    setFormError(null);
    setSubmitting(true);
    try {
      await login(validated.value);
      setPassword('');
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.fields) {
          setFieldErrors(err.fields);
        }
        setFormError(err.message);
      } else {
        setFormError('Could not sign in. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleBootstrap = async (event: FormEvent) => {
    event.preventDefault();
    const validated = validateBootstrapAdmin({ fullName, email, password });
    if (!validated.ok || !validated.value) {
      setFieldErrors(validated.errors);
      setFormError(null);
      return;
    }

    setFieldErrors({});
    setFormError(null);
    setSubmitting(true);
    try {
      await bootstrapAdmin(validated.value);
      setPassword('');
      setFullName('');
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.fields) {
          setFieldErrors(err.fields);
        }
        setFormError(err.message);
      } else {
        setFormError('Could not initialize the Platform Super Admin account.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const isBootstrapMode = authModalMode === 'bootstrap' && bootstrapAvailable;

  return (
    <Modal
      open={authModalOpen}
      title={
        !databaseReady
          ? 'MySQL database setup required'
          : isBootstrapMode
            ? 'Initialize Platform Super Admin'
            : 'Sign in to EDUVO'
      }
      description={
        !databaseReady
          ? 'Authentication and school persistence run on MySQL via Prisma and are currently unconfigured.'
          : isBootstrapMode
            ? 'Create the first Platform Super Admin account. This one-time setup locks automatically once saved.'
            : 'Session tokens are kept in memory only and cleared when you sign out or reload the tab.'
      }
      onClose={closeAuthModal}
      footer={
        !databaseReady ? (
          <>
            <Button variant="secondary" onClick={() => void refreshBootstrapStatus()}>
              Recheck status
            </Button>
            <Button onClick={closeAuthModal}>Close</Button>
          </>
        ) : undefined
      }
    >
      {!databaseReady ? (
        <div className="space-y-4 text-sm text-slate-600 leading-relaxed">
          <p>
            Configure a local MySQL connection in your <code className="font-mono text-xs text-slate-900">.env</code> file
            and run the Prisma migration before creating accounts or onboarding schools:
          </p>
          <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
{`DATABASE_URL="mysql://root:YOUR_PASSWORD@localhost:3306/eduvo_dev"
npm run prisma:generate
npm run prisma:migrate:dev -- --name init_phase2`}
          </pre>
          <p className="text-xs text-slate-500">
            No demo credentials or fake in-memory storage are used at runtime. Once connected,
            return here to run the one-time Platform Super Admin setup.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {bootstrapAvailable && (
            <Tabs
              ariaLabel="Authentication mode"
              activeValue={authModalMode}
              onChange={(mode) => {
                setFieldErrors({});
                setFormError(null);
                openAuthModal(mode);
              }}
              items={[
                { value: 'bootstrap', label: 'First-run setup' },
                { value: 'login', label: 'Sign in' },
              ]}
            />
          )}

          {formError && (
            <p
              role="alert"
              className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
            >
              {formError}
            </p>
          )}

          {isBootstrapMode ? (
            <form onSubmit={handleBootstrap} className="space-y-4" noValidate>
              <FormField
                id="bootstrap-fullname"
                label="Full name"
                required
                error={fieldErrors.fullName}
              >
                <Input
                  id="bootstrap-fullname"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Platform owner name"
                  hasError={Boolean(fieldErrors.fullName)}
                  autoComplete="name"
                />
              </FormField>

              <FormField
                id="bootstrap-email"
                label="Email address"
                required
                error={fieldErrors.email}
              >
                <Input
                  id="bootstrap-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@eduvo.example.gh"
                  hasError={Boolean(fieldErrors.email)}
                  autoComplete="email"
                />
              </FormField>

              <FormField
                id="bootstrap-password"
                label="Password"
                required
                error={fieldErrors.password}
                hint="Minimum 10 characters with uppercase, lowercase, and a number."
              >
                <Input
                  id="bootstrap-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  hasError={Boolean(fieldErrors.password)}
                  autoComplete="new-password"
                />
              </FormField>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
                <Button type="button" variant="ghost" onClick={closeAuthModal}>
                  Cancel
                </Button>
                <Button type="submit" loading={submitting}>
                  Create Super Admin
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4" noValidate>
              <FormField id="login-email" label="Email address" required error={fieldErrors.email}>
                <Input
                  id="login-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@school.example.edu.gh"
                  hasError={Boolean(fieldErrors.email)}
                  autoComplete="email"
                />
              </FormField>

              <FormField id="login-password" label="Password" required error={fieldErrors.password}>
                <Input
                  id="login-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  hasError={Boolean(fieldErrors.password)}
                  autoComplete="current-password"
                />
              </FormField>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
                <Button type="button" variant="ghost" onClick={closeAuthModal}>
                  Cancel
                </Button>
                <Button type="submit" loading={submitting}>
                  Sign in
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </Modal>
  );
}
