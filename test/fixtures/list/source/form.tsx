// A sign-up form for jsx-element, JSX attribute values, copy-removal and hook lists.
import type { InputHTMLAttributes, FormEvent } from 'react'
import { useEffect, useRef, useState } from 'react'

import { TopicPicker, Link } from './ui'

interface Props {
  nickname: InputHTMLAttributes<HTMLInputElement>
  draft: { topics: string[]; email: string }
  picker: { name: string; value: string[] }
  onSave: (draft: Props['draft']) => void
  errors: Record<string, string>
  privacy: string
  terms: string
  busy: boolean
  help: string
}

export function sortTopics(topics: readonly string[]): string[] {
  return [...topics].sort()
}

export function listErrors(errors: Record<string, string>): string[] {
  return Object.keys(errors).toSorted()
}

export function SignUp({ nickname, picker, onSave, errors, privacy, draft, terms, busy, help }: Props) {
  let email = useRef<HTMLInputElement>(null)
  let [open, setOpen] = useState(false)

  useEffect(() => {
    email.current?.focus()
  }, [email, open])

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSave({ ...draft, topics: [...draft.topics].sort() })
  }

  return (
    <form name="signup" aria-label="Sign up" onSubmit={save}>
      <p>
        Fill in every field, then press Save.
      </p>
      <div role="alert">{errors.email}</div>
      <label htmlFor="email">Email</label>
      <input
        id="email"
        type="email"
        name="email"
        placeholder="you@example.com"
        aria-invalid={errors.email ? 'true' : undefined}
        ref={email}
        required
      />
      <label htmlFor="nickname">
        Nickname <input {...nickname} id="nickname" type="text" />
      </label>
      <TopicPicker {...picker} />
      <button type="button" aria-expanded={open} aria-controls="extra" onClick={() => setOpen(!open)}>
        More
      </button>
      <fieldset id="extra" aria-live={'polite'} disabled={busy}>
        <img src="/topics.svg" alt="Topics" />
        <p>Signed up as {draft.email}</p>
      </fieldset>
      <nav role="navigation">
        <a href={help}>Help</a>
        <Link to={terms}>Terms</Link>
        <Link href={privacy}>Privacy</Link>
      </nav>
      <button type={'submit'} disabled={busy}>Save</button>
      <button type="reset" aria-label="Clear">&times;</button>
      <svg aria-hidden="true" viewBox="0 0 16 16">
        <path id="check" d="M2 8l4 4 8-8" />
      </svg>
    </form>
  )
}
