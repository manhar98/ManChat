const express = require('express');
const router = express.Router();
const protect = require('../middleware/authMiddleware');
const { limiter } = require('../middleware/apiSecurity');
const mediaUpload = require('../middleware/mediaUpload');
const statusMediaLimit = limiter({ limit: 10, windowMs: 60000, key: req => String(req.user._id) });
const statusWriteLimit = limiter({ limit: 30, windowMs: 60000, key: req => String(req.user._id) });
const statusMediaReadLimit = limiter({ limit: 120, windowMs: 60000, key: req => String(req.user._id) });
const { createTextStatus, getMyStatuses, getStatusFeed, createMediaStatus, getStatusMedia, markStatusViewed, getStatusViewers, replyToStatus, getStatusContacts, getStatusPrivacy, updateStatusPrivacy, deleteStatus } = require('../controllers/statusController');

router.post('/text', protect, statusWriteLimit, createTextStatus);
router.get('/my', protect, getMyStatuses);
router.get('/feed', protect, getStatusFeed);
router.post('/media', protect, statusMediaLimit, mediaUpload, createMediaStatus);
router.get('/media/:statusId', protect, statusMediaReadLimit, getStatusMedia);

router.get('/contacts', protect, getStatusContacts);
router.get('/privacy', protect, getStatusPrivacy);
router.patch('/privacy', protect, updateStatusPrivacy);

router.post('/:statusId/view', protect, markStatusViewed);
router.get('/:statusId/viewers', protect, getStatusViewers);

router.post('/:statusId/reply', protect, statusWriteLimit, replyToStatus);

router.delete('/:statusId', protect, deleteStatus);

module.exports = router;
