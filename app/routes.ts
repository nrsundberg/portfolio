import { del, form, get, post, put, resources, route } from 'remix/fetch-router/routes'

export const assetsBase = '/assets'

export const routes = route({
  assets: `${assetsBase}/*path`,
  home: '/',
  api: route('api', {
    chat: post('/chat'),
    browse: post('/browse'),
  }),
  admin: route('admin', {
    index: get('/'),
    login: get('/login'),
    loginSubmit: post('/login'),
    logout: post('/logout'),
    chatsIndex: get('/chats'),
    chatShow: get('/chats/:sessionId'),
    visits: get('/visits'),
    browses: get('/browses'),
  }),
})
