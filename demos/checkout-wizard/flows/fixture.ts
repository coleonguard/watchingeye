import { watchFixture } from 'watchingeye';
import eye from '../eye.config.js';

export const { test, expect } = watchFixture(eye);
