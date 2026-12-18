const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

// Import models
const User = require('./User');
const UserSettings = require('./UserSettings');
const PremiumPlan = require('./PremiumPlan');
const UserSubscription = require('./UserSubscription');
const PremiumCode = require('./PremiumCode');
const BlockedUser = require('./BlockedUser');
const Contact = require('./Contact');
const Conversation = require('./Conversation');
const ConversationMember = require('./ConversationMember');
const GroupRole = require('./GroupRole');
const MemberRole = require('./MemberRole');
const Message = require('./Message');
const MessageStatus = require('./MessageStatus');
const MessageReaction = require('./MessageReaction');
const MessageEdit = require('./MessageEdit');
const CallHistory = require('./CallHistory');
const CallParticipant = require('./CallParticipant');
const Notification = require('./Notification');
const UserSession = require('./UserSession');
const FriendRequest = require('./FriendRequest');
const VoiceChannel = require('./VoiceChannel');
const VoiceState = require('./VoiceState');
const UserIpRule = require('./UserIpRule');
const AuthAttempt = require('./AuthAttempt');
const WebauthnCredential = require('./WebauthnCredential');
const WebauthnChallenge = require('./WebauthnChallenge');
const AuditLog = require('./AuditLog');
const InviteLink = require('./InviteLink');
const MessageStar = require('./MessageStar');
const ContactTag = require('./ContactTag');
const ContactTagMap = require('./ContactTagMap');
const UserReport = require('./UserReport');
const Poll = require('./Poll');
const PollOption = require('./PollOption');
const PollVote = require('./PollVote');
const FeatureFlag = require('./FeatureFlag');
const SystemSetting = require('./SystemSetting');
const UserWarning = require('./UserWarning');
const ContentFilter = require('./ContentFilter');
const Announcement = require('./Announcement');
const MediaFlag = require('./MediaFlag');
const Achievement = require('./Achievement');
const UserAchievement = require('./UserAchievement');
const EmailChangeRequest = require('./EmailChangeRequest');
const CommunityServer = require('./CommunityServer');
const ServerChannel = require('./ServerChannel');
const ServerMember = require('./ServerMember');
const ServerMessage = require('./ServerMessage');
const ServerCategory = require('./ServerCategory');
const ServerRole = require('./ServerRole');
const ServerEmoji = require('./ServerEmoji');
const ServerAuditLog = require('./ServerAuditLog');
const ServerInvite = require('./ServerInvite');
const ServerBan = require('./ServerBan');
const ServerBot = require('./ServerBot');
const ServerChannelRead = require('./ServerChannelRead');
const ServerMessageReaction = require('./ServerMessageReaction');
const AdminNote = require('./AdminNote');
const BannedIp = require('./BannedIp');
const Badge = require('./Badge');
const UserBadge = require('./UserBadge');

Badge.hasMany(UserBadge, { foreignKey: 'badge_id', as: 'holders' });
UserBadge.belongsTo(Badge, { foreignKey: 'badge_id', as: 'badge' });
UserBadge.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

// Define associations
// User associations
User.hasOne(UserSettings, { foreignKey: 'user_id' });
UserSettings.belongsTo(User, { foreignKey: 'user_id' });

User.hasMany(UserSubscription, { foreignKey: 'user_id' });
UserSubscription.belongsTo(User, { foreignKey: 'user_id' });
User.hasMany(PremiumCode, { foreignKey: 'created_by', as: 'CreatedPremiumCodes' });
PremiumCode.belongsTo(User, { foreignKey: 'created_by', as: 'Creator' });

User.hasMany(BlockedUser, { foreignKey: 'user_id', as: 'BlockedByMe' });
User.hasMany(BlockedUser, { foreignKey: 'blocked_user_id', as: 'BlockedMe' });
BlockedUser.belongsTo(User, { foreignKey: 'user_id', as: 'Blocker' });
BlockedUser.belongsTo(User, { foreignKey: 'blocked_user_id', as: 'Blocked' });

User.hasMany(Contact, { foreignKey: 'user_id' });
Contact.belongsTo(User, { foreignKey: 'user_id' });
Contact.belongsTo(User, { foreignKey: 'contact_id', as: 'ContactUser' });

User.hasMany(ContactTag, { foreignKey: 'user_id' });
ContactTag.belongsTo(User, { foreignKey: 'user_id' });
Contact.hasMany(ContactTagMap, { foreignKey: 'contact_id' });
ContactTagMap.belongsTo(Contact, { foreignKey: 'contact_id' });
ContactTag.hasMany(ContactTagMap, { foreignKey: 'tag_id' });
ContactTagMap.belongsTo(ContactTag, { foreignKey: 'tag_id' });

User.hasMany(ConversationMember, { foreignKey: 'user_id' });
ConversationMember.belongsTo(User, { foreignKey: 'user_id' });

User.hasMany(Message, { foreignKey: 'sender_id' });
Message.belongsTo(User, { foreignKey: 'sender_id', as: 'Sender' });

User.hasMany(Notification, { foreignKey: 'user_id' });
Notification.belongsTo(User, { foreignKey: 'user_id' });
User.hasMany(Announcement, { foreignKey: 'created_by' });
Announcement.belongsTo(User, { foreignKey: 'created_by', as: 'Creator' });
Announcement.hasMany(Notification, { foreignKey: 'announcement_id' });
Notification.belongsTo(Announcement, { foreignKey: 'announcement_id' });

User.hasMany(UserSession, { foreignKey: 'user_id' });
UserSession.belongsTo(User, { foreignKey: 'user_id' });

User.hasMany(UserIpRule, { foreignKey: 'user_id' });
UserIpRule.belongsTo(User, { foreignKey: 'user_id' });

User.hasMany(WebauthnCredential, { foreignKey: 'user_id' });
WebauthnCredential.belongsTo(User, { foreignKey: 'user_id' });

User.hasMany(WebauthnChallenge, { foreignKey: 'user_id' });
WebauthnChallenge.belongsTo(User, { foreignKey: 'user_id' });

User.hasMany(AuditLog, { foreignKey: 'user_id' });
AuditLog.belongsTo(User, { foreignKey: 'user_id' });

User.hasMany(EmailChangeRequest, { foreignKey: 'user_id' });
EmailChangeRequest.belongsTo(User, { foreignKey: 'user_id' });

// Premium associations
PremiumPlan.hasMany(UserSubscription, { foreignKey: 'plan_id' });
UserSubscription.belongsTo(PremiumPlan, { foreignKey: 'plan_id' });
PremiumPlan.hasMany(PremiumCode, { foreignKey: 'plan_id' });
PremiumCode.belongsTo(PremiumPlan, { foreignKey: 'plan_id' });

// Conversation associations
User.hasMany(Conversation, { foreignKey: 'created_by' });
Conversation.belongsTo(User, { foreignKey: 'created_by', as: 'Creator' });

Conversation.hasMany(ConversationMember, { foreignKey: 'conversation_id' });
ConversationMember.belongsTo(Conversation, { foreignKey: 'conversation_id' });

Conversation.hasMany(Message, { foreignKey: 'conversation_id' });
Message.belongsTo(Conversation, { foreignKey: 'conversation_id' });

Conversation.hasMany(GroupRole, { foreignKey: 'conversation_id' });
GroupRole.belongsTo(Conversation, { foreignKey: 'conversation_id' });

Conversation.hasMany(CallHistory, { foreignKey: 'conversation_id' });
CallHistory.belongsTo(Conversation, { foreignKey: 'conversation_id' });

Conversation.hasMany(InviteLink, { foreignKey: 'conversation_id' });
InviteLink.belongsTo(Conversation, { foreignKey: 'conversation_id' });
User.hasMany(InviteLink, { foreignKey: 'created_by' });
InviteLink.belongsTo(User, { foreignKey: 'created_by', as: 'Creator' });

// Role associations
ConversationMember.hasMany(MemberRole, { foreignKey: 'member_id' });
MemberRole.belongsTo(ConversationMember, { foreignKey: 'member_id' });

GroupRole.hasMany(MemberRole, { foreignKey: 'role_id' });
MemberRole.belongsTo(GroupRole, { foreignKey: 'role_id' });

// Message associations
Message.hasMany(MessageStatus, { foreignKey: 'message_id' });
MessageStatus.belongsTo(Message, { foreignKey: 'message_id', as: 'Message' });

Message.hasMany(MessageReaction, { foreignKey: 'message_id' });
MessageReaction.belongsTo(Message, { foreignKey: 'message_id' });

Message.hasMany(MessageEdit, { foreignKey: 'message_id' });
MessageEdit.belongsTo(Message, { foreignKey: 'message_id' });
Conversation.hasMany(MessageEdit, { foreignKey: 'conversation_id' });
MessageEdit.belongsTo(Conversation, { foreignKey: 'conversation_id' });
User.hasMany(MessageEdit, { foreignKey: 'editor_id' });
MessageEdit.belongsTo(User, { foreignKey: 'editor_id', as: 'Editor' });

Message.hasOne(MediaFlag, { foreignKey: 'message_id' });
MediaFlag.belongsTo(Message, { foreignKey: 'message_id' });
User.hasMany(MediaFlag, { foreignKey: 'flagged_by' });
MediaFlag.belongsTo(User, { foreignKey: 'flagged_by', as: 'FlaggedBy' });

Message.belongsTo(Message, { foreignKey: 'reply_to_id', as: 'ReplyTo' });
Message.belongsTo(Message, { foreignKey: 'forwarded_from_id', as: 'ForwardedFrom' });

Message.hasMany(MessageStar, { foreignKey: 'message_id' });
MessageStar.belongsTo(Message, { foreignKey: 'message_id' });
User.hasMany(MessageStar, { foreignKey: 'user_id' });
MessageStar.belongsTo(User, { foreignKey: 'user_id' });

Conversation.hasMany(Poll, { foreignKey: 'conversation_id' });
Poll.belongsTo(Conversation, { foreignKey: 'conversation_id' });
Poll.belongsTo(Message, { foreignKey: 'message_id' });
Message.hasOne(Poll, { foreignKey: 'message_id' });
Poll.hasMany(PollOption, { foreignKey: 'poll_id' });
PollOption.belongsTo(Poll, { foreignKey: 'poll_id' });
Poll.hasMany(PollVote, { foreignKey: 'poll_id' });
PollVote.belongsTo(Poll, { foreignKey: 'poll_id' });
PollOption.hasMany(PollVote, { foreignKey: 'option_id' });
PollVote.belongsTo(PollOption, { foreignKey: 'option_id' });
User.hasMany(PollVote, { foreignKey: 'user_id' });
PollVote.belongsTo(User, { foreignKey: 'user_id' });

User.hasMany(MessageStatus, { foreignKey: 'user_id' });
MessageStatus.belongsTo(User, { foreignKey: 'user_id' });

User.hasMany(MessageReaction, { foreignKey: 'user_id' });
MessageReaction.belongsTo(User, { foreignKey: 'user_id' });

// Call associations
User.hasMany(CallHistory, { foreignKey: 'caller_id' });
CallHistory.belongsTo(User, { foreignKey: 'caller_id', as: 'Caller' });

CallHistory.hasMany(CallParticipant, { foreignKey: 'call_id' });
CallParticipant.belongsTo(CallHistory, { foreignKey: 'call_id' });

User.hasMany(CallParticipant, { foreignKey: 'user_id' });
CallParticipant.belongsTo(User, { foreignKey: 'user_id' });

// Friend Request associations
User.hasMany(FriendRequest, { foreignKey: 'sender_id', as: 'SentFriendRequests' });
User.hasMany(FriendRequest, { foreignKey: 'receiver_id', as: 'ReceivedFriendRequests' });
FriendRequest.belongsTo(User, { foreignKey: 'sender_id', as: 'Sender' });
FriendRequest.belongsTo(User, { foreignKey: 'receiver_id', as: 'Receiver' });

// Voice Channel associations (Discord-style)
Conversation.hasMany(VoiceChannel, { foreignKey: 'conversation_id' });
VoiceChannel.belongsTo(Conversation, { foreignKey: 'conversation_id' });

User.hasMany(VoiceChannel, { foreignKey: 'created_by' });
VoiceChannel.belongsTo(User, { foreignKey: 'created_by', as: 'Creator' });

VoiceChannel.hasMany(VoiceState, { foreignKey: 'channel_id' });
VoiceState.belongsTo(VoiceChannel, { foreignKey: 'channel_id' });

User.hasOne(VoiceState, { foreignKey: 'user_id' }); // Bir kullanıcı sadece bir kanalda olabilir
VoiceState.belongsTo(User, { foreignKey: 'user_id' });

CommunityServer.hasMany(ServerChannel, { foreignKey: 'server_id' });
ServerChannel.belongsTo(CommunityServer, { foreignKey: 'server_id' });
CommunityServer.hasMany(ServerMember, { foreignKey: 'server_id' });
ServerMember.belongsTo(CommunityServer, { foreignKey: 'server_id' });
ServerMember.belongsTo(User, { foreignKey: 'user_id' });
User.hasMany(ServerMember, { foreignKey: 'user_id' });
ServerChannel.hasMany(ServerMessage, { foreignKey: 'channel_id' });
ServerMessage.belongsTo(ServerChannel, { foreignKey: 'channel_id' });
ServerMessage.belongsTo(User, { foreignKey: 'user_id' });
User.hasMany(ServerMessage, { foreignKey: 'user_id' });
ServerAuditLog.belongsTo(User, { foreignKey: 'user_id' });

User.hasMany(UserReport, { foreignKey: 'reporter_id', as: 'ReportsMade' });
User.hasMany(UserReport, { foreignKey: 'target_user_id', as: 'ReportsReceived' });
UserReport.belongsTo(User, { foreignKey: 'reporter_id', as: 'Reporter' });
UserReport.belongsTo(User, { foreignKey: 'target_user_id', as: 'Target' });

User.hasMany(UserWarning, { foreignKey: 'user_id' });
UserWarning.belongsTo(User, { foreignKey: 'user_id' });
User.hasMany(UserWarning, { foreignKey: 'created_by', as: 'WarningsCreated' });
UserWarning.belongsTo(User, { foreignKey: 'created_by', as: 'Creator' });
User.hasMany(UserWarning, { foreignKey: 'dismissed_by', as: 'WarningsDismissed' });
UserWarning.belongsTo(User, { foreignKey: 'dismissed_by', as: 'DismissedBy' });

User.hasMany(ContentFilter, { foreignKey: 'created_by' });
ContentFilter.belongsTo(User, { foreignKey: 'created_by', as: 'Creator' });

User.hasMany(Achievement, { foreignKey: 'created_by' });
Achievement.belongsTo(User, { foreignKey: 'created_by', as: 'Creator' });

User.hasMany(UserAchievement, { foreignKey: 'user_id' });
UserAchievement.belongsTo(User, { foreignKey: 'user_id' });

Achievement.hasMany(UserAchievement, { foreignKey: 'achievement_id' });
UserAchievement.belongsTo(Achievement, { foreignKey: 'achievement_id' });

module.exports = {
    sequelize,
    Sequelize,
    User,
    UserSettings,
    PremiumPlan,
    UserSubscription,
    PremiumCode,
    BlockedUser,
    Contact,
    Conversation,
    ConversationMember,
    GroupRole,
    MemberRole,
    Message,
    MessageStatus,
    MessageReaction,
    MessageEdit,
    CallHistory,
    CallParticipant,
    Notification,
    UserSession,
    FriendRequest,
    VoiceChannel,
    VoiceState,
    UserIpRule,
    AuthAttempt,
    WebauthnCredential,
    WebauthnChallenge,
    AuditLog,
    InviteLink,
    MessageStar,
    ContactTag,
    ContactTagMap,
    UserReport,
    Poll,
    PollOption,
    PollVote,
    FeatureFlag,
    SystemSetting,
    UserWarning,
    ContentFilter,
    Announcement,
    MediaFlag,
    Achievement,
    UserAchievement,
    EmailChangeRequest,
    CommunityServer,
    ServerChannel,
    ServerMember,
    ServerMessage,
    ServerCategory,
    ServerRole,
    ServerEmoji,
    ServerAuditLog,
    ServerInvite,
    ServerBan,
    ServerBot,
    ServerChannelRead,
    ServerMessageReaction,
    AdminNote,
    BannedIp,
    Badge,
    UserBadge
};
