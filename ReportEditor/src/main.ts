import { mount } from 'svelte'
import '@fontsource-variable/inter'
import '@fontsource-variable/inter/wght-italic.css'
import '@fontsource-variable/source-serif-4'
import '@fontsource-variable/source-serif-4/wght-italic.css'
import './ui.css'
import './paper.css'
import App from './App.svelte'

mount(App, { target: document.getElementById('app')! })
