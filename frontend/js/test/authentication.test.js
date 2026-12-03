/** Tests token storage, retrieval, and logout behavior. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAuthToken, getAuthToken, logOut, setAuthToken } from '../authentication'
import * as Requests from '../requests.js'
import * as Cache from '../cache.js'
import * as Database from '../database.js'

describe('authentication', () => {
    beforeEach(() => {
        sessionStorage.clear()
    })

    it('stores and returns an authentication token', () => {
        setAuthToken('Auth Token')

        expect(getAuthToken()).toBe('Auth Token')
    })

    it('returns null when no token has been stored', () => {
        expect(getAuthToken()).toBeNull()
    })

    it('removes the stored token when null is supplied', () => {
        setAuthToken(null)

        expect(sessionStorage.getItem('authentication_token')).toBeNull()
        expect(getAuthToken()).toBeNull()
    })

    it('can suppress a stored token with forceNoToken', () => {
        setAuthToken('Auth Token')

        expect(getAuthToken(true)).toBeNull()
        expect(getAuthToken()).toBe('Auth Token')
    })

    it('clears the authentication token', () => {
        setAuthToken('Auth Token')

        clearAuthToken()

        expect(getAuthToken()).toBeNull()
    })

    it('logs out and clears session preferences after server revocation', async () => {
        const revoke = vi.spyOn(Database, 'request').mockResolvedValue(null)
        setAuthToken('Auth Token')
        Cache.setShowFullDisplayName(true)
        Cache.setMainhand('left')

        await logOut()
        expect(revoke).toHaveBeenCalledWith('/auth/logout', { method: 'POST' })
        revoke.mockRestore()

        expect(getAuthToken()).toBeNull()
        expect(Cache.getShowFullDisplayName()).toBe(false)
        expect(sessionStorage.getItem('mainhand')).toBeNull()
    })
})

it('retains the token when remote logout fails so it can be retried', async () => {
    sessionStorage.setItem('authentication_token', 'retry-token');
    const revoke = vi.spyOn(Database, 'request').mockRejectedValue(new Error('offline'));
    expect(await logOut()).toBe(false);
    expect(getAuthToken()).toBe('retry-token');
    revoke.mockRestore();
});
