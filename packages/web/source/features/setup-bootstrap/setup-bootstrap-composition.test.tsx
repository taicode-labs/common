import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { SetupBootstrapTextField } from './fields.js'
import { SetupBootstrapForm } from './form.js'
import { SetupBootstrapLayout } from './layout.js'

import type { SetupBootstrapFieldErrors } from './form.js'

interface CustomValues extends Record<string, unknown> {
  readonly siteName: string
  readonly smtpHost: string
}

const INITIAL_VALUES: CustomValues = {
  siteName: '',
  smtpHost: '',
}

interface CustomSetupPageProps {
  readonly submit: (values: CustomValues) => Promise<void> | void
}

function CustomSetupPage(props: CustomSetupPageProps) {
  const [savedValues, setSavedValues] = useState<CustomValues | null>(null)

  const validate = (values: CustomValues): SetupBootstrapFieldErrors<CustomValues> => {
    if (values.siteName.trim() === '') return { siteName: '站点名称不能为空' }
    return {}
  }

  return (
    <SetupBootstrapLayout headerActions={null} title="初始化 Notice">
      <SetupBootstrapForm
        initialValues={INITIAL_VALUES}
        validate={validate}
        submit={props.submit}
        submitLabel="保存初始化配置"
        onSuccess={setSavedValues}
      >
        {({ values, errors, setValue, disabled }) => (
          <>
            <SetupBootstrapTextField
              id="custom-site-name"
              label="站点名称"
              value={values.siteName}
              error={errors.siteName}
              disabled={disabled}
              onChange={value => setValue('siteName', value)}
            />
            <SetupBootstrapTextField
              id="custom-smtp-host"
              label="SMTP 地址"
              value={values.smtpHost}
              disabled={disabled}
              onChange={value => setValue('smtpHost', value)}
            />
            {savedValues === null ? null : <p>{`saved:${savedValues.siteName}`}</p>}
          </>
        )}
      </SetupBootstrapForm>
    </SetupBootstrapLayout>
  )
}

describe('setup bootstrap composition', () => {
  it('renders business-defined fields in the shared shell and form', async () => {
    const submit = vi.fn(async () => {})
    render(<CustomSetupPage submit={submit} />)

    fireEvent.change(screen.getByLabelText('站点名称'), { target: { value: 'Notice' } })
    fireEvent.change(screen.getByLabelText('SMTP 地址'), { target: { value: 'smtp.example.com' } })
    fireEvent.click(screen.getByRole('button', { name: '保存初始化配置' }))

    await waitFor(() => {
      expect(submit).toHaveBeenCalledWith({
        siteName: 'Notice',
        smtpHost: 'smtp.example.com',
      })
    })
    expect(await screen.findByText('saved:Notice')).toBeInTheDocument()
  })

  it('runs business validation before submit', () => {
    const submit = vi.fn()
    render(<CustomSetupPage submit={submit} />)

    fireEvent.click(screen.getByRole('button', { name: '保存初始化配置' }))

    expect(screen.getByText('站点名称不能为空')).toBeInTheDocument()
    expect(submit).not.toHaveBeenCalled()
  })
})
