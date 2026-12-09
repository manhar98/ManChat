const express = require('express');
const router = express.Router();
const protect = require('../middleware/authMiddleware');
const mediaUpload = require('../middleware/mediaUpload');
const { createTextStatus, getMyStatuses, getStatusFeed, createMediaStatus, getStatusMedia, markStatusViewed, getStatusViewers, replyToStatus, getStatusContacts, getStatusPrivacy, updateStatusPrivacy, deleteStatus } = require('../controllers/statusController');

router.post('/text', protect, createTextStatus);
router.get('/my', protect, getMyStatuses);
router.get('/feed', protect, getStatusFeed);
router.post('/media', protect, mediaUpload, createMediaStatus);
router.get('/media/:statusId', protect, getStatusMedia);

router.get('/contacts', protect, getStatusContacts);
router.get('/privacy', protect, getStatusPrivacy);
router.patch('/privacy', protect, updateStatusPrivacy);

router.post('/:statusId/view', protect, markStatusViewed);
router.get('/:statusId/viewers', protect, getStatusViewers);

router.post('/:statusId/reply', protect, replyToStatus);

router.delete('/:statusId', protect, deleteStatus);

module.exports = router;
