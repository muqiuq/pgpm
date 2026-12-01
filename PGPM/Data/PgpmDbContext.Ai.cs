using Microsoft.EntityFrameworkCore;
using PGPM.Ai;

namespace PGPM.Data;

/// <summary>
/// The AI (docs/25 §4, PNMTD's AI tables): the models, the request log, the spending and the budget's marks, and the chats with
/// their messages. Server-only; nothing here is synced.
/// </summary>
public partial class PgpmDbContext
{
    public DbSet<AiModelEntity> AiModels => Set<AiModelEntity>();

    public DbSet<AiRequestEntity> AiRequests => Set<AiRequestEntity>();

    public DbSet<AiSpendingEntity> AiSpending => Set<AiSpendingEntity>();

    public DbSet<AiBudgetStateEntity> AiBudgetState => Set<AiBudgetStateEntity>();

    public DbSet<AiChatEntity> AiChats => Set<AiChatEntity>();

    public DbSet<AiChatMessageEntity> AiChatMessages => Set<AiChatMessageEntity>();

    private static void ConfigureAi(ModelBuilder b)
    {
        b.Entity<AiModelEntity>(e =>
        {
            e.ToTable("ai_models", t =>
            {
                EnumCheck<AiApi>(t, "ai_models", "api");
                EnumCheck<AiEditFormat>(t, "ai_models", "edit_format");
                t.HasCheckConstraint("ck_ai_models_patch", "edit_format <> 'patch' OR api = 'responses'");
                t.HasCheckConstraint("ck_ai_models_label", "char_length(label) BETWEEN 1 AND 100");
            });
            e.HasIndex(m => m.Label).IsUnique();
            e.HasOne<AiModelEntity>().WithMany().HasForeignKey(m => m.StrongerModelId).OnDelete(DeleteBehavior.SetNull);
        });
        b.Entity<AiRequestEntity>(e =>
        {
            e.ToTable("ai_requests", t =>
            {
                EnumCheck<AiRole>(t, "ai_requests", "role");
                EnumCheck<AiOutcome>(t, "ai_requests", "outcome");
                t.HasCheckConstraint("ck_ai_requests_clearance", "clearance BETWEEN 1 AND 3");
            });
            e.Property(r => r.Id).UseIdentityAlwaysColumn();
            e.Property(r => r.Purpose).HasMaxLength(64);
            e.Property(r => r.ModelAsked).HasMaxLength(200);
            e.Property(r => r.ModelServed).HasMaxLength(200);
            e.Property(r => r.Provider).HasMaxLength(128);
            e.Property(r => r.GenerationId).HasMaxLength(200);
            e.Property(r => r.PromptVersion).HasMaxLength(32);
            e.Property(r => r.Error).HasMaxLength(1000);
            e.Property(r => r.SubjectType).HasMaxLength(32);
            e.Property(r => r.Cost).HasColumnType("numeric(12,6)");
            e.Property(r => r.Clearance).HasDefaultValue((short)1);
            e.HasIndex(r => r.At);
            e.HasIndex(r => r.UserId);
            e.HasIndex(r => r.RunId);
        });
        b.Entity<AiSpendingEntity>(e =>
        {
            e.ToTable("ai_spending");
            e.HasKey(s => new { s.Day, s.Purpose, s.Model, s.UserId });
            e.Property(s => s.Purpose).HasMaxLength(64);
            e.Property(s => s.Model).HasMaxLength(200);
            e.Property(s => s.Cost).HasColumnType("numeric(12,6)");
        });
        b.Entity<AiBudgetStateEntity>(e =>
        {
            e.ToTable("ai_budget_state");
            e.HasKey(s => s.Period);
            e.Property(s => s.Period).HasMaxLength(16);
        });
        b.Entity<AiChatEntity>(e =>
        {
            e.ToTable("ai_chats", t => t.HasCheckConstraint("ck_ai_chats_subject_type", "subject_type IN ('app')"));
            e.HasIndex(c => new { c.UserId, c.SubjectType, c.SubjectId });
            e.HasIndex(c => c.UpdatedAt);
            e.HasOne<Auth.UserEntity>().WithMany().HasForeignKey(c => c.UserId).OnDelete(DeleteBehavior.Cascade);
        });
        b.Entity<AiChatMessageEntity>(e =>
        {
            e.ToTable("ai_chat_messages", t => t.HasCheckConstraint("ck_ai_chat_messages_role", "role IN ('user', 'assistant', 'tool')"));
            e.HasIndex(m => new { m.ChatId, m.Seq }).IsUnique();
            e.Property(m => m.Native).HasColumnType("jsonb");
            e.Property(m => m.ToolCalls).HasColumnType("jsonb");
            e.Property(m => m.Checks).HasColumnType("jsonb");
            e.Property(m => m.Cost).HasColumnType("numeric(12,6)");
            e.HasOne<AiChatEntity>().WithMany().HasForeignKey(m => m.ChatId).OnDelete(DeleteBehavior.Cascade);
        });
    }
}
